"""
第一层评测 — 检索质量指标

两个核心指标：
┌─────────────────────┬──────────────────────────────────────────────────────┐
│ 指标                 │ 含义                                                  │
├─────────────────────┼──────────────────────────────────────────────────────┤
│ context_precision   │ 上下文精确率：召回的 chunk 中，有多少是真正有用的？      │
│                     │ = 有用 chunk 数 / 召回 chunk 总数                      │
│                     │ 衡量"召回得准不准"                                     │
├─────────────────────┼──────────────────────────────────────────────────────┤
│ context_recall      │ 上下文召回率：回答必需的信息，都找回来了吗？            │
│                     │ = (参考 chunk 被覆盖的数量) / 参考 chunk 总数           │
│                     │ 衡量"召回得全不全"                                     │
└─────────────────────┴──────────────────────────────────────────────────────┘

评测方法：
- context_precision: LLM-as-Judge，逐 chunk 判断是否对回答问题有贡献
- context_recall:    先用文本相似度匹配，再用 LLM 判断语义覆盖

联合诊断：
  precision 高 + recall 低 → 检索策略过于保守，漏掉相关 chunk
  precision 低 + recall 高 → 召回太多噪音，Reranker 或 embedding 需优化
  两者都低               → embedding 质量差 / chunk 切分粒度不对 / 召回策略问题
"""
from __future__ import annotations

import asyncio
import logging
from typing import List, Tuple

from tests.rag_eval.schema import EvalSample, ReferenceChunk
from tests.rag_eval.metrics._llm_judge import call_judge

logger = logging.getLogger(__name__)

# 判断"chunk 对回答是否有用"时，文本相似度的最低阈值（基于字符重叠）
CHAR_OVERLAP_THRESHOLD = 0.3


# =====================================================================
# Context Precision（上下文精确率）
# =====================================================================

async def compute_context_precision(sample: EvalSample) -> Tuple[float, dict]:
    """
    计算单条样本的上下文精确率。

    做法：对每个召回的 chunk，让 LLM 判断它是否对回答该问题有价值。
    precision = useful_chunks / total_retrieved_chunks

    Returns:
        (score, trace) — score ∈ [0, 1]，trace 包含逐 chunk 判断详情
    """
    retrieved = sample.retrieved_chunks
    if not retrieved:
        return 0.0, {"reason": "未召回任何 chunk"}

    question = sample.question
    ground_truth = sample.ground_truth

    judgments = []
    tasks = []

    for i, chunk in enumerate(retrieved):
        chunk_text = chunk.get("text", "")
        tasks.append(
            _judge_chunk_usefulness(
                question=question,
                ground_truth=ground_truth,
                chunk_text=chunk_text,
                chunk_index=i,
            )
        )

    results = await asyncio.gather(*tasks, return_exceptions=True)

    useful_count = 0
    for i, result in enumerate(results):
        if isinstance(result, Exception):
            logger.warning(f"Chunk {i} 判断失败: {result}")
            judgments.append({"chunk_index": i, "useful": False, "reason": str(result)})
        else:
            is_useful, reason = result
            judgments.append({
                "chunk_index": i,
                "chunk_preview": retrieved[i].get("text", "")[:80] + "...",
                "useful": is_useful,
                "reason": reason,
            })
            if is_useful:
                useful_count += 1

    score = useful_count / len(retrieved)
    trace = {
        "total_retrieved": len(retrieved),
        "useful_count": useful_count,
        "judgments": judgments,
    }
    return round(score, 4), trace


async def _judge_chunk_usefulness(
    question: str,
    ground_truth: str,
    chunk_text: str,
    chunk_index: int,
) -> Tuple[bool, str]:
    """
    让 LLM 判断一个 chunk 是否对回答问题有贡献。
    返回 (is_useful: bool, reason: str)
    """
    prompt = f"""你是一个严格的 RAG 评测专家。

【用户问题】
{question}

【标准参考答案】
{ground_truth}

【待评估的召回片段】
{chunk_text[:600]}

请判断：这个召回片段是否对回答该问题有实质性帮助？
要求非常严格：如果片段只是相关话题，但不含回答问题所需的具体信息，判为"无用"。

请用以下格式回复（必须严格遵守）：
结论：有用 / 无用
理由：（一句话说明）"""

    response = await call_judge(prompt)
    is_useful = "有用" in response and "无用" not in response
    reason = response.strip()
    return is_useful, reason


# =====================================================================
# Context Recall（上下文召回率）
# =====================================================================

async def compute_context_recall(sample: EvalSample) -> Tuple[float, dict]:
    """
    计算单条样本的上下文召回率。

    做法：
    1. 对每条参考 chunk（黄金数据中标注的"应被召回"的关键区块）
    2. 在实际召回结果中寻找语义覆盖（先字符重叠粗筛，再 LLM 精判）
    3. recall = 被覆盖的参考 chunk 数 / 参考 chunk 总数

    Returns:
        (score, trace) — score ∈ [0, 1]
    """
    reference_chunks = sample.reference_chunks
    retrieved_chunks = sample.retrieved_chunks

    if not reference_chunks:
        return 1.0, {"reason": "未设置参考 chunk，默认满分（请补充黄金数据）"}
    if not retrieved_chunks:
        return 0.0, {"reason": "实际召回为空"}

    retrieved_texts = [c.get("text", "") for c in retrieved_chunks]
    coverage_results = []
    tasks = []

    for ref_chunk in reference_chunks:
        tasks.append(
            _check_reference_coverage(
                ref_chunk=ref_chunk,
                retrieved_texts=retrieved_texts,
                question=sample.question,
            )
        )

    results = await asyncio.gather(*tasks, return_exceptions=True)

    covered_count = 0
    for i, result in enumerate(results):
        ref = reference_chunks[i]
        if isinstance(result, Exception):
            logger.warning(f"参考 chunk {i} 覆盖检查失败: {result}")
            coverage_results.append({
                "ref_preview": ref.text[:80] + "...",
                "covered": False,
                "reason": str(result),
            })
        else:
            covered, best_match_idx, reason = result
            coverage_results.append({
                "ref_preview": ref.text[:80] + "...",
                "covered": covered,
                "best_match_chunk_index": best_match_idx,
                "reason": reason,
            })
            if covered:
                covered_count += 1

    score = covered_count / len(reference_chunks)
    trace = {
        "total_reference_chunks": len(reference_chunks),
        "covered_count": covered_count,
        "coverage_details": coverage_results,
    }
    return round(score, 4), trace


async def _check_reference_coverage(
    ref_chunk: ReferenceChunk,
    retrieved_texts: List[str],
    question: str,
) -> Tuple[bool, int, str]:
    """
    检查一条参考 chunk 是否在召回结果中被覆盖。
    分两步：
    1. 字符 n-gram 重叠粗筛（找出候选）
    2. LLM 精判语义覆盖
    返回 (covered, best_match_index, reason)
    """
    ref_text = ref_chunk.text

    # ---- Step 1: 字符重叠粗筛（快速，无需 LLM）---------------------
    best_idx = -1
    best_overlap = 0.0

    for i, ret_text in enumerate(retrieved_texts):
        overlap = _char_overlap_ratio(ref_text, ret_text)
        if overlap > best_overlap:
            best_overlap = overlap
            best_idx = i

    # 重叠足够高，直接视为覆盖（省 LLM 费用）
    if best_overlap >= 0.6:
        return True, best_idx, f"字符重叠率 {best_overlap:.0%}，直接命中"

    # ---- Step 2: LLM 语义覆盖判断 -----------------------------------
    # 取重叠率最高的 3 个候选进行精判
    candidates_with_score = sorted(
        enumerate(retrieved_texts),
        key=lambda x: _char_overlap_ratio(ref_text, x[1]),
        reverse=True,
    )[:3]

    if not candidates_with_score:
        return False, -1, "无召回片段可比对"

    candidates_text = "\n\n---\n\n".join(
        f"[召回片段 {idx}]:\n{text[:400]}"
        for idx, text in candidates_with_score
    )

    prompt = f"""你是一个严格的 RAG 评测专家。

【用户问题】
{question}

【黄金参考片段（应该被召回的关键内容）】
{ref_text[:400]}

【实际召回的候选片段】
{candidates_text}

请判断：上述召回候选片段中，是否有任何一个在语义上覆盖了黄金参考片段的核心信息？
判断标准：核心事实、数据、结论等关键信息是否存在于召回片段中（措辞可以不同，但含义必须一致）。

请用以下格式回复：
结论：已覆盖 / 未覆盖
理由：（一句话说明）"""

    response = await call_judge(prompt)
    covered = "已覆盖" in response and "未覆盖" not in response
    return covered, candidates_with_score[0][0] if covered else -1, response.strip()


def _char_overlap_ratio(text_a: str, text_b: str) -> float:
    """计算两段文本的字符 bigram 重叠率"""
    if not text_a or not text_b:
        return 0.0

    def bigrams(s: str):
        s = s.replace(" ", "").replace("\n", "")
        return set(s[i:i+2] for i in range(len(s) - 1))

    a_set = bigrams(text_a)
    b_set = bigrams(text_b)

    if not a_set:
        return 0.0

    return len(a_set & b_set) / len(a_set)
