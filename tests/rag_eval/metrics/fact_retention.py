"""
专利专项评测 — 关键事实保留率。

衡量三件事：
  1. reference_chunks 中的关键事实锚点（价格/时间/地点/政策/数量）是否被召回；
  2. 是否进入最终答案；
  3. 哪些锚点在答案中被丢失。

该指标是确定性的，不调用 LLM，适合做消融实验：
  - 普通父节点折叠 vs 折叠前 Top-K 事实绑定；
  - mixed / macro 两种 query_type；
  - 开启 / 关闭确定性补召回。
"""
from __future__ import annotations

from typing import List, Tuple

from server.knowledge_base.confidence import normalize_entity
from server.knowledge_base.fact_extractor import extract_entities
from server.knowledge_base.fact_schema import FACT_DIMENSIONS
from tests.rag_eval.schema import EvalSample


def _extract_anchors(text: str) -> List[str]:
    anchors: List[str] = []
    seen: set[str] = set()
    for entity in extract_entities(text or ""):
        if entity.dimension not in FACT_DIMENSIONS:
            continue
        normalized = normalize_entity(entity.text)
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        anchors.append(normalized)
    return anchors


async def compute_fact_retention(sample: EvalSample) -> Tuple[float, dict]:
    """
    返回 (answer_retention_score, trace)。

    - answer_retention_score = 最终答案覆盖的关键事实锚点数 / 参考事实锚点总数
    - trace.retrieval_retention = 召回上下文覆盖的锚点数 / 参考事实锚点总数
    """
    if sample.reference_facts:
        judgments = {str(j.get("fact_id")): j for j in sample.fact_judgments}
        ids = [str(f.get("id")) for f in sample.reference_facts]
        if len(set(ids)) != len(ids) or any(not f.get("id") for f in sample.reference_facts):
            return None, {"reason": "事实标注缺少唯一 id"}
        if any(not all(key in f for key in ("entity", "attribute", "value", "condition", "source")) for f in sample.reference_facts):
            return None, {"reason": "事实标注需要 entity、attribute、value、condition 和 source 字段"}
        if len(judgments) != len(sample.fact_judgments) or set(judgments) - set(ids):
            return None, {"reason": "审核记录包含重复或未知的事实 id"}
        if any(judgments.get(i, {}).get("answer") not in ("correct", "incorrect", "missing") for i in ids):
            return None, {"reason": "事实尚未完成人工审核", "fact_ids": ids}
        correct = sum(judgments[i]["answer"] == "correct" for i in ids)
        context_values = [judgments[i].get("context") for i in ids]
        context_score = (sum(v == "correct" for v in context_values) / len(ids)
                         if all(v in ("correct", "incorrect", "missing") for v in context_values) else None)
        return correct / len(ids), {"method": "manual", "judgments": judgments, "fact_count": len(ids), "context_retention": context_score}

    reference_text = "\n".join(
        ref.text for ref in sample.reference_chunks if ref.text
    )
    anchors = _extract_anchors(reference_text)

    if not anchors:
        return None, {
            "reason": "reference_chunks 中没有可识别的价格/时间/地点/政策/数量锚点",
            "anchors": [],
        }

    answer_text = normalize_entity(sample.actual_answer or "")
    context_text = normalize_entity(
        "\n".join(str(chunk.get("text") or "") for chunk in sample.retrieved_chunks or [])
    )

    answer_hit = [anchor for anchor in anchors if anchor in answer_text]
    context_hit = [anchor for anchor in anchors if anchor in context_text]

    answer_missing = [anchor for anchor in anchors if anchor not in answer_text]
    context_missing = [anchor for anchor in anchors if anchor not in context_text]

    score = len(answer_hit) / len(anchors)
    trace = {
        "method": "anchor_matching_not_fact_accuracy",
        "anchors": anchors,
        "answer_hit": answer_hit,
        "answer_missing": answer_missing,
        "context_hit": context_hit,
        "context_missing": context_missing,
        "retrieval_retention": round(len(context_hit) / len(anchors), 4),
        "answer_retention": round(score, 4),
        # 供压缩效果/消融分析：mixed vs macro 的上下文字符数对比
        "context_chars": len(context_text),
        "answer_chars": len(answer_text),
    }
    return score, trace
