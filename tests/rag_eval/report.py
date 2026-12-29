"""
评测报告生成器

将评测结果转化为可读报告：
1. 控制台彩色摘要（带诊断建议）
2. JSON 详细结果（机器可读，用于追踪历史趋势）
3. Markdown 报告（适合保存归档）
"""
from __future__ import annotations

import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional

from tests.rag_eval.schema import EvalDataset, EvalSample

logger = logging.getLogger(__name__)

# 各指标的及格线（低于此值触发警告）
THRESHOLDS = {
    "context_precision":     0.70,
    "context_recall":        0.70,
    "faithfulness":          0.80,
    "answer_relevancy":      0.75,
    "fact_retention":        0.80,
    "pdf_chunk_hit_rate":    0.80,
    "pdf_page_accuracy":     0.75,
    "pdf_table_accuracy":    0.70,
    "pdf_ocr_quality":       0.85,
    "pdf_chart_understanding": 0.65,
}


class RAGEvalReport:
    """评测结果报告器"""

    def __init__(self, dataset: EvalDataset):
        self.dataset = dataset
        self.summary = self._compute_summary()

    def _compute_summary(self) -> Dict[str, float]:
        """计算所有样本的各指标平均分"""
        metric_scores: Dict[str, List[float]] = {}

        for sample in self.dataset.samples:
            for metric, score in sample.scores.items():
                if score is not None:
                    metric_scores.setdefault(metric, []).append(score)

        return {
            metric: round(sum(scores) / len(scores), 4)
            for metric, scores in metric_scores.items()
        }

    def print_console_report(self):
        """打印控制台摘要报告（带指标诊断）"""
        print("\n" + "=" * 70)
        print(f"  RAG 评测报告")
        print(f"  数据集: {self.dataset.name}  |  样本数: {len(self.dataset.samples)}")
        print(f"  评测时间: {datetime.now().strftime('%Y-%m-%d %H:%M')}")
        print("=" * 70)

        # ---- 第一层：检索指标 ----------------------------------------
        print("\n【第一层：检索质量】")
        self._print_metric("context_precision", "上下文精确率", "召回的 chunk 中有多少真正有用")
        self._print_metric("context_recall",    "上下文召回率", "必需信息有没有被找全")

        # ---- 第二层：生成指标 ----------------------------------------
        print("\n【第二层：生成质量】")
        self._print_metric("faithfulness",      "忠实度",       "回答有没有脑补/编造")
        self._print_metric("answer_relevancy",  "答案相关性",   "回答有没有切中问题")
        if "fact_retention" in self.summary:
            self._print_metric(
                "fact_retention",
                "关键事实保留率",
                "价格/时间/地点/政策/数量锚点是否进入最终答案",
            )

        # ---- PDF 专项 ------------------------------------------------
        pdf_metrics = {
            k: v for k, v in self.summary.items()
            if k.startswith("pdf_")
        }
        if pdf_metrics:
            print("\n【PDF 专项指标】")
            self._print_metric("pdf_chunk_hit_rate",       "Chunk 命中率",  "是否从正确文档召回")
            self._print_metric("pdf_page_accuracy",        "页码准确率",    "召回 chunk 页码是否正确")
            self._print_metric("pdf_table_accuracy",       "表格解析准确率","表格关键数据是否正确提取")
            self._print_metric("pdf_ocr_quality",          "OCR 质量",      "扫描件识别漏字率")
            self._print_metric("pdf_chart_understanding",  "图表理解质量",  "图表关键信息是否被正确描述")

        # ---- 诊断建议 ------------------------------------------------
        print("\n【自动诊断建议】")
        self._print_diagnosis()

        print("\n" + "=" * 70)

    def _print_metric(self, key: str, label: str, desc: str):
        """打印单个指标行"""
        score = self.summary.get(key)
        if score is None:
            print(f"  {label:<18} {'N/A':>8}    （未评测）")
            return

        threshold = THRESHOLDS.get(key, 0.70)
        bar = self._score_bar(score)
        status = "✓" if score >= threshold else "⚠"
        warning = f"  ← 低于及格线 {threshold:.0%}" if score < threshold else ""

        print(f"  {status} {label:<16} {score:>6.1%}  {bar}  {desc}{warning}")

    def _score_bar(self, score: float, width: int = 12) -> str:
        """生成文字进度条"""
        filled = int(score * width)
        return "[" + "█" * filled + "░" * (width - filled) + "]"

    def _print_diagnosis(self):
        """根据指标组合输出诊断建议"""
        cp = self.summary.get("context_precision")
        cr = self.summary.get("context_recall")
        fa = self.summary.get("faithfulness")
        ar = self.summary.get("answer_relevancy")

        diagnoses = []

        if cp is not None and cr is not None:
            if cp < 0.70 and cr < 0.70:
                diagnoses.append(
                    "⚠ precision 和 recall 双低 → "
                    "根本问题在 embedding 质量、chunk 切分粒度或召回策略，建议优先排查"
                )
            elif cp < 0.70 and cr >= 0.70:
                diagnoses.append(
                    "⚠ precision 低 + recall 高 → "
                    "召回了太多噪音，Reranker 过滤效果差，建议调整 Reranker 或提升 embedding"
                )
            elif cp >= 0.70 and cr < 0.70:
                diagnoses.append(
                    "⚠ precision 高 + recall 低 → "
                    "召回策略过于保守，漏掉相关 chunk，建议增大 top_k 或放宽检索策略"
                )

        if fa is not None and ar is not None:
            if fa >= 0.80 and ar < 0.70:
                diagnoses.append(
                    "⚠ faithfulness 高 + relevancy 低 → "
                    "召回的上下文不包含回答问题所需信息，核心是检索问题而非生成问题"
                )
            elif fa < 0.70 and ar >= 0.75:
                diagnoses.append(
                    "⚠ faithfulness 低 + relevancy 高 → "
                    "模型在编造内容（答题方向对但有虚构），建议加强 Prompt 约束或换更保守的模型"
                )
            elif fa < 0.70 and ar < 0.70:
                diagnoses.append(
                    "⚠ 生成质量双低 → "
                    "模型理解或生成能力不足，且存在编造，建议综合检查 Prompt 和模型选型"
                )

        if cp is not None and fa is not None and cp >= 0.80 and fa >= 0.85 and ar is not None and ar >= 0.80:
            diagnoses.append("✓ 所有核心指标良好，RAG 系统表现优秀！")

        if not diagnoses:
            diagnoses.append("评测数据不足，无法生成诊断建议（请确保各类指标都有样本）")

        for d in diagnoses:
            print(f"  {d}")

    def save_markdown(self, path: str | Path):
        """保存 Markdown 格式报告"""
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)

        lines = [
            f"# RAG 评测报告",
            f"\n**数据集**: {self.dataset.name}",
            f"**样本数**: {len(self.dataset.samples)}",
            f"**评测时间**: {datetime.now().strftime('%Y-%m-%d %H:%M')}",
            f"\n---\n",
            "## 指标汇总\n",
            "| 层级 | 指标 | 得分 | 状态 | 说明 |",
            "|------|------|------|------|------|",
        ]

        metric_table = [
            ("第一层：检索", "context_precision", "上下文精确率", "召回 chunk 中有多少真正有用"),
            ("第一层：检索", "context_recall", "上下文召回率", "必需信息有没有被找全"),
            ("第二层：生成", "faithfulness", "忠实度", "回答有没有脑补/编造"),
            ("第二层：生成", "answer_relevancy", "答案相关性", "回答有没有切中问题"),
            ("PDF 专项", "pdf_chunk_hit_rate", "Chunk 命中率", "是否从正确文档召回"),
            ("PDF 专项", "pdf_page_accuracy", "页码准确率", "召回 chunk 页码是否正确"),
            ("PDF 专项", "pdf_table_accuracy", "表格解析准确率", "表格关键数据是否正确提取"),
            ("PDF 专项", "pdf_ocr_quality", "OCR 质量", "扫描件识别漏字率"),
            ("PDF 专项", "pdf_chart_understanding", "图表理解质量", "图表关键信息是否被正确描述"),
        ]

        for layer, key, label, desc in metric_table:
            score = self.summary.get(key)
            if score is None:
                continue
            threshold = THRESHOLDS.get(key, 0.70)
            status = "✅" if score >= threshold else "⚠️"
            lines.append(f"| {layer} | {label} | **{score:.1%}** | {status} | {desc} |")

        # 诊断部分
        lines += ["\n---\n", "## 自动诊断\n"]
        cp = self.summary.get("context_precision")
        cr = self.summary.get("context_recall")
        fa = self.summary.get("faithfulness")
        ar = self.summary.get("answer_relevancy")

        if cp is not None and cr is not None and cp < 0.70 and cr < 0.70:
            lines.append("> ⚠️ **precision 和 recall 双低** — 根本问题在 embedding 质量、chunk 切分粒度或召回策略")
        if fa is not None and ar is not None and fa >= 0.80 and ar < 0.70:
            lines.append("> ⚠️ **faithfulness 高 + relevancy 低** — 核心是检索问题，召回内容不包含所需信息")
        if fa is not None and fa < 0.70:
            lines.append("> ⚠️ **faithfulness 低** — 模型存在编造，建议加强 Prompt 约束")

        # 样本明细
        lines += ["\n---\n", "## 样本明细\n"]
        for i, sample in enumerate(self.dataset.samples):
            lines.append(f"### 样本 {i+1}: {sample.id or sample.question[:40]}")
            lines.append(f"**问题**: {sample.question}")
            lines.append(f"**实际回答**: {sample.actual_answer[:200]}...")
            scores_str = " | ".join(
                f"{k}={v:.3f}" for k, v in sample.scores.items() if v is not None
            )
            lines.append(f"**得分**: {scores_str}\n")

        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines))

        logger.info(f"Markdown 报告已保存: {path}")

    def save_json(self, path: str | Path):
        """保存 JSON 格式详细结果"""
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)

        report_data = {
            "meta": {
                "dataset_name": self.dataset.name,
                "sample_count": len(self.dataset.samples),
                "eval_time": datetime.now().isoformat(),
            },
            "summary": self.summary,
            "thresholds": THRESHOLDS,
            "samples": [
                {
                    "id": s.id,
                    "question": s.question,
                    "ground_truth": s.ground_truth,
                    "actual_answer": s.actual_answer,
                    "scores": s.scores,
                    "fact_trace": s.eval_trace.get("fact_retention", {}),
                    "retrieved_chunk_count": len(s.retrieved_chunks),
                }
                for s in self.dataset.samples
            ],
        }

        with open(path, "w", encoding="utf-8") as f:
            json.dump(report_data, f, ensure_ascii=False, indent=2)

        logger.info(f"JSON 详细结果已保存: {path}")
