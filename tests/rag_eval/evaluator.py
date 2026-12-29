"""
RAG 评测主调度器

整合三层评测，对每条 EvalSample 执行完整的评测流程：

  第一层：检索评测  → context_precision + context_recall
  第二层：生成评测  → faithfulness + answer_relevancy
  第三层：PDF专项  → chunk_hit + page_accuracy + table/ocr/chart（按 eval_type）

使用方式（两步走）：
  Step 1. 准备数据集（JSON），填入 question + ground_truth + reference_chunks
  Step 2. 实现 RAGRunner（见下方 AbstractRAGRunner），将你的 RAG 系统接入

示例：
    from tests.rag_eval.evaluator import RAGEvaluator, run_evaluation
    from tests.rag_eval.schema import EvalDataset

    dataset = EvalDataset.from_json("tests/rag_eval/dataset/my_dataset.json")
    results = await run_evaluation(
        dataset=dataset,
        rag_runner=MyRAGRunner(),
        enable_pdf_metrics=True,
    )
"""
from __future__ import annotations

import asyncio
import logging
import time
from abc import ABC, abstractmethod
from typing import List, Optional, Tuple

from tests.rag_eval.schema import EvalDataset, EvalSample
from tests.rag_eval.metrics.retrieval import (
    compute_context_precision,
    compute_context_recall,
)
from tests.rag_eval.metrics.generation import (
    compute_faithfulness,
    compute_answer_relevancy,
)
from tests.rag_eval.metrics.pdf_specific import compute_all_pdf_metrics
from tests.rag_eval.metrics.fact_retention import compute_fact_retention

logger = logging.getLogger(__name__)


# =====================================================================
# 抽象 RAG Runner（接入你的 RAG 系统）
# =====================================================================

class AbstractRAGRunner(ABC):
    """
    抽象 RAG 运行器基类。
    继承此类并实现 run() 方法，将你的 RAG 系统接入评测框架。
    """

    @abstractmethod
    async def run(self, question: str) -> Tuple[str, List[dict]]:
        """
        运行 RAG 系统，返回答案和召回 chunk 列表。

        Args:
            question: 用户问题

        Returns:
            (answer, retrieved_chunks)
            - answer: 生成的回答字符串
            - retrieved_chunks: List[dict]，每个 dict 格式：
              {
                "chunk_id": "...",
                "text": "...",
                "metadata": {
                    "file_name": "...",
                    "page_num": 5,
                    "chunk_type": "text|table|image_summary",
                    "section_path": [...],
                    ...
                },
                "score": 0.85,
              }
        """
        ...


# =====================================================================
# 内置 RAG Runner（对接现有 EmeiKnowledgeBase + PDF chain）
# =====================================================================

class FullRAGRunner(AbstractRAGRunner):
    """运行实际 RAG 子图及最终生成，返回门控采用的证据。"""

    def __init__(self, query_type: str = "mixed"):
        self.query_type = query_type

    async def run(self, question: str) -> Tuple[str, List[dict]]:
        from server.agent.graph import rag_subgraph_app
        from server.agent.nodes.synthesizer import synthesizer_node
        state = await rag_subgraph_app.ainvoke({
            "query": question, "user_query": question, "query_type": self.query_type,
            "enable_web_search": False, "rag_context": [], "visited_nodes": [],
            "rag_trajectory": [], "leap_count": 0, "rag_loop_count": 0,
            "supplement_added_count": 1,
        })
        evidence = state.get("rag_final_result", "")
        result = await synthesizer_node({
            "user_query": question, "messages": [], "long_term_profile": {},
            "is_chat_only": False, "session_id": "rag-evaluation", "disable_memory_write": True,
            "tasks": {1: {"step": 1, "description": question, "agent": "rag_agent", "result": evidence}},
        })
        return result["final_answer"], [{"chunk_id": "final_context", "text": evidence, "metadata": {"rag_trajectory": state.get("rag_trajectory", []), "raw_evidence": state.get("active_context", []), "final_generation_context": evidence, "generation_messages": result.get("generation_messages", [])}}]


class EmeiRAGRunner(AbstractRAGRunner):
    """
    对接现有 Emei RAG 系统的 Runner（通用 md/word 知识库）。
    """
    def __init__(self, top_k: int = 8, query_type: str = "mixed"):
        self.top_k = top_k
        self.query_type = query_type

    async def run(self, question: str) -> Tuple[str, List[dict]]:
        from server.knowledge_base.handler import kb_handler
        from server.knowledge_base.views import build_llm_view
        from server.knowledge_base.fact_schema import format_facts, parse_facts

        # 检索
        nodes = kb_handler.retrieve_with_rerank(
            query_str=question,
            top_k=self.top_k,
            rerank_top_n=6,
            query_type=self.query_type,
        )

        retrieved_chunks = []
        context_parts = []

        for node in nodes:
            meta = node.node.metadata
            text = build_llm_view(node.node)
            facts = parse_facts(meta.get("key_facts"))
            if facts:
                text = f"{text}\n\n【关键事实】\n{format_facts(facts)}"

            retrieved_chunks.append({
                "chunk_id": node.node_id,
                "text": text,
                "metadata": meta,
                "score": node.score or 0.0,
            })
            context_parts.append(text[:800])

        # 简单生成（直接用 grader_llm 生成回答，不走完整 agent 链）
        context_str = "\n\n---\n\n".join(context_parts[:5])
        answer = await _simple_generate(question, context_str)

        return answer, retrieved_chunks


class PDFRAGRunner(AbstractRAGRunner):
    """
    对接 PDF 专用 RAG 链的 Runner。
    """
    def __init__(self, top_k: int = 8, doc_id: Optional[str] = None):
        self.top_k = top_k
        self.doc_id = doc_id  # 限定检索某个文档，None 表示全库

    async def run(self, question: str) -> Tuple[str, List[dict]]:
        from server.pdf_rag.pdf_handler import pdf_kb

        # 向量检索
        retrieved = pdf_kb.search(
            query=question,
            top_k=self.top_k,
            doc_id=self.doc_id,
        )

        context_parts = [c["text"][:500] for c in retrieved[:5]]
        context_str = "\n\n---\n\n".join(context_parts)
        answer = await _simple_generate(question, context_str)

        return answer, retrieved


async def _simple_generate(question: str, context: str) -> str:
    """使用 grader_llm 生成简洁回答（评测用，不走完整 agent 链）"""
    from tests.rag_eval.metrics._llm_judge import call_judge

    prompt = f"""请根据以下参考资料回答用户问题。

【参考资料】
{context}

【用户问题】
{question}

要求：
- 严格基于参考资料回答，不要编造
- 如果参考资料中没有足够信息，明确说明
- 回答简洁准确，直接给出答案"""

    return await call_judge(prompt)


# =====================================================================
# 核心评测调度器
# =====================================================================

class RAGEvaluator:
    """
    RAG 评测调度器。
    对每条样本并发执行三层评测，汇总分数。
    """

    def __init__(
        self,
        rag_runner: AbstractRAGRunner,
        enable_pdf_metrics: bool = False,
        enable_fact_metrics: bool = False,
        max_concurrent: int = 3,  # 并发评测样本数（避免 LLM 限流）
    ):
        self.rag_runner = rag_runner
        self.enable_pdf_metrics = enable_pdf_metrics
        self.enable_fact_metrics = enable_fact_metrics
        self.max_concurrent = max_concurrent
        self._semaphore = asyncio.Semaphore(max_concurrent)

    async def evaluate_sample(self, sample: EvalSample) -> EvalSample:
        """对单条样本执行完整三层评测"""
        async with self._semaphore:
            sample_id = sample.id or sample.question[:30]
            logger.info(f"  评测样本: [{sample_id}]")
            t0 = time.time()

            # ---- Step 1: 运行 RAG 系统，获取实际结果 --------------------
            try:
                if not getattr(self.rag_runner, "preserves_judgments", False):
                    answer, retrieved_chunks = await self.rag_runner.run(sample.question)
                    sample.actual_answer = answer
                    sample.retrieved_chunks = retrieved_chunks
                    sample.fact_judgments = []
            except Exception as e:
                logger.error(f"  RAG 运行失败: {e}")
                sample.actual_answer = f"[RAG 运行错误: {e}]"
                sample.retrieved_chunks = []

            # ---- Step 2: 三层评测（并发）-------------------------------
            # 用 (指标名, 协程) 显式配对，避免新增指标时索引错位
            metric_tasks = [
                ("context_precision", compute_context_precision(sample)),
                ("context_recall", compute_context_recall(sample)),
                ("faithfulness", compute_faithfulness(sample)),
                ("answer_relevancy", compute_answer_relevancy(sample)),
            ]

            if self.enable_fact_metrics:
                metric_tasks.append(
                    ("fact_retention", compute_fact_retention(sample))
                )

            if self.enable_pdf_metrics:
                metric_tasks.append(
                    ("pdf_metrics", compute_all_pdf_metrics(sample))
                )

            results = await asyncio.gather(
                *[task for _, task in metric_tasks],
                return_exceptions=True,
            )

            # ---- Step 3: 解析结果 ---------------------------------------
            scores = {}
            traces = {}

            for (name, _), result in zip(metric_tasks, results):
                if name == "pdf_metrics":
                    if isinstance(result, Exception):
                        logger.warning(f"  PDF 专项指标计算失败: {result}")
                    else:
                        scores.update(result.get("scores", {}))
                        traces["pdf_metrics"] = result.get("traces", {})
                    continue

                if isinstance(result, Exception):
                    logger.warning(f"  指标 {name} 计算失败: {result}")
                    scores[name] = None
                    traces[name] = {"error": str(result)}
                else:
                    score, trace = result
                    scores[name] = score
                    traces[name] = trace

            sample.scores = scores
            sample.eval_trace = traces

            elapsed = time.time() - t0
            _log_sample_result(sample_id, scores, elapsed)

            return sample

    async def evaluate_dataset(self, dataset: EvalDataset) -> EvalDataset:
        """对整个数据集执行评测"""
        logger.info(f"\n{'=' * 60}")
        logger.info(f"RAG 评测启动: {dataset.name}")
        logger.info(f"样本数: {len(dataset.samples)}, 并发数: {self.max_concurrent}")
        logger.info(f"PDF 专项: {'开启' if self.enable_pdf_metrics else '关闭'}")
        logger.info(f"事实保留专项: {'开启' if self.enable_fact_metrics else '关闭'}")
        logger.info(f"{'=' * 60}\n")

        t0 = time.time()

        tasks = [self.evaluate_sample(s) for s in dataset.samples]
        evaluated = await asyncio.gather(*tasks, return_exceptions=True)

        # 合并结果
        evaluated_samples = []
        for i, result in enumerate(evaluated):
            if isinstance(result, Exception):
                logger.error(f"样本 {i} 评测失败: {result}")
                evaluated_samples.append(dataset.samples[i])  # 保留原样本
            else:
                evaluated_samples.append(result)

        dataset.samples = evaluated_samples

        elapsed = time.time() - t0
        logger.info(f"\n评测完成，耗时 {elapsed:.1f}s")

        return dataset


# =====================================================================
# 便捷入口函数
# =====================================================================

async def run_evaluation(
    dataset: EvalDataset,
    rag_runner: AbstractRAGRunner,
    enable_pdf_metrics: bool = False,
    enable_fact_metrics: bool = False,
    max_concurrent: int = 3,
    save_path: Optional[str] = None,
) -> EvalDataset:
    """
    一键运行完整评测流程。

    Args:
        dataset:            黄金评测数据集
        rag_runner:         RAG 系统运行器
        enable_pdf_metrics: 是否启用 PDF 专项指标
        enable_fact_metrics: 是否启用关键事实保留率指标
        max_concurrent:     最大并发样本数
        save_path:          评测结果保存路径（JSON），None 则不保存

    Returns:
        填充了所有评测分数的 EvalDataset
    """
    evaluator = RAGEvaluator(
        rag_runner=rag_runner,
        enable_pdf_metrics=enable_pdf_metrics,
        enable_fact_metrics=enable_fact_metrics,
        max_concurrent=max_concurrent,
    )
    result_dataset = await evaluator.evaluate_dataset(dataset)

    if save_path:
        result_dataset.to_json(save_path)
        logger.info(f"评测结果已保存: {save_path}")

    return result_dataset


def _log_sample_result(sample_id: str, scores: dict, elapsed: float):
    """打印单条样本评测结果"""
    score_str = " | ".join(
        f"{k.replace('_', ' ')}={v:.3f}" if v is not None else f"{k}=N/A"
        for k, v in scores.items()
        if not k.startswith("pdf_") or v is not None
    )
    logger.info(f"  ✓ [{sample_id}] {score_str} ({elapsed:.1f}s)")
