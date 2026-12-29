"""
专利 S3 的确定性置信度评估与实体差集计算。

对应专利：
  P_conf = Mean(Scores) - lambda * Var(Scores)
  lambda in [0.5, 2.0]

  DeltaE = E_query \\ E_context

以及一个工程增强：当 DeltaE 为空但上下文对查询实体缺少相应事实维度时，
额外把该实体列为“维度覆盖缺口”，交给 BM25 补召回。这样可以处理
“上下文提到了洗象池，但没有洗象池开放时间”这类专利实体差集覆盖不到的情况。

本模块只依赖 fact_extractor / fact_schema，不依赖 LlamaIndex。
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable, List, Sequence, Set

from .fact_extractor import classify_text_dimensions, extract_entities, split_sentences
from .fact_schema import FACT_DIMENSIONS


# 问句中的高频虚词/泛化词，不作为缺失实体
_STOP_ENTITIES: Set[str] = {
    "什么", "怎么", "怎样", "如何", "哪些", "哪个", "哪里", "多少", "几个",
    "是否", "有没有", "介绍", "一下", "请问", "我想", "知道", "了解", "相关",
    "情况", "内容", "方面", "问题", "可以", "需要", "以及", "还有", "分别",
    "具体", "主要", "一般", "现在", "目前",
}

_PUNCT_RE = re.compile(r"[\s，。！？、；：,.!?;:《》\"'“”‘’（）()【】\[\]<>《》]+")
_LOCATION_INTENT_RE = re.compile(r"位于|地址|在哪|哪里|怎么走|路线|距离|交通|位置|怎么去")


def infer_query_dimensions(query: str) -> List[str]:
    """
    推断用户真正想问的事实维度。

    注意：地名实体本身会带出 location 维度，但用户问“洗象池的开放时间”
    时，意图是 time，不是 location。因此除非 query 明确在问位置/路线，
    否则把 location 从“意图维度”中剔除。
    """
    dimensions = set(classify_text_dimensions(query or ""))
    if not _LOCATION_INTENT_RE.search(query or ""):
        dimensions.discard("location")
    return [key for key in FACT_DIMENSIONS if key in dimensions]


@dataclass
class ConfidenceResult:
    mean: float
    variance: float
    score: float
    band: str  # high / ambiguous / low


def compute_confidence(
    scores: Sequence[float],
    lambda_: float = 1.0,
    tau_low: float = 0.55,
    tau_high: float = 0.75,
) -> ConfidenceResult:
    """
    专利置信度公式：均值减去 lambda 倍方差。

    scores 应传入“命中叶子节点与用户查询的原始稠密余弦相似度”，
    不能传 RRF 分数、Rerank 分数或父节点人为分数。
    """
    values: List[float] = []
    for score in scores or []:
        try:
            value = float(score)
        except (TypeError, ValueError):
            continue
        if value != value:  # NaN
            continue
        # 保留负余弦：负相关也是真实相似度，不能裁成 0 改变均值/方差
        values.append(max(-1.0, min(1.0, value)))

    if not values:
        return ConfidenceResult(mean=0.0, variance=0.0, score=0.0, band="low")

    mean = sum(values) / len(values)
    variance = sum((value - mean) ** 2 for value in values) / len(values)
    raw_score = mean - float(lambda_) * variance
    score = raw_score

    if score >= float(tau_high):
        band = "high"
    elif score >= float(tau_low):
        band = "ambiguous"
    else:
        band = "low"

    return ConfidenceResult(
        mean=round(mean, 6),
        variance=round(variance, 6),
        score=round(score, 6),
        band=band,
    )


def normalize_entity(text: str) -> str:
    return _PUNCT_RE.sub("", str(text or "")).strip().lower()


def entity_set(text: str) -> Set[str]:
    """抽取并规范化文本中的实体集合。"""
    result: Set[str] = set()
    for entity in extract_entities(text or ""):
        normalized = normalize_entity(entity.text)
        if not normalized:
            continue
        if normalized in _STOP_ENTITIES:
            continue
        if len(normalized) < 2 and not normalized.isdigit():
            continue
        # 过滤时间/编号中的短数字碎片（如 8:00 被拆出的 00），长数字保留
        if normalized.isdigit() and len(normalized) <= 2:
            continue
        result.add(normalized)
    return result


def entity_difference(query: str, context_text: str) -> List[str]:
    """
    DeltaE = E_query \\ E_context。

    采用“包含即覆盖”的宽松判定：query 实体只要作为子串出现在上下文
    的任意实体或正文中，就认为上下文已经覆盖，避免“峨眉山”与
    “峨眉山景区”被误判成两个实体。
    """
    query_entities = entity_set(query)
    context_entities = entity_set(context_text)
    context_norm = normalize_entity(context_text)

    missing: List[str] = []
    for entity in query_entities:
        if entity in context_entities:
            continue
        if entity and entity in context_norm:
            continue
        missing.append(entity)

    # 长实体优先（通常信息量更大），最多交给补召回 6 个，避免查询词爆炸
    missing.sort(key=lambda x: (-len(x), x))
    return missing[:6]


def dimension_coverage_gaps(query: str, context_text: str) -> List[str]:
    """
    实体已在上下文中出现，但缺少查询所需事实维度时，返回这些实体。

    示例：
      query = "洗象池的开放时间"
      context = "洗象池位于峨眉山中段。"
      DeltaE 为空，但 context 没有 time 维度，返回 ["洗象池"]。
    """
    query_dimensions = infer_query_dimensions(query)
    if not query_dimensions:
        return []

    context_norm = normalize_entity(context_text)
    sentences = split_sentences(context_text or "")
    gaps: List[str] = []

    for entity in entity_set(query):
        if len(entity) < 2:
            continue
        if entity not in context_norm:
            continue  # 完全没出现，交给 entity_difference
        covered = False
        for sentence in sentences:
            sentence_norm = normalize_entity(sentence)
            if entity not in sentence_norm:
                continue
            if set(classify_text_dimensions(sentence)) & set(query_dimensions):
                covered = True
                break
        if not covered:
            gaps.append(entity)

    gaps.sort(key=lambda x: (-len(x), x))
    return gaps[:4]


def find_missing_entities(
    query: str,
    context_text: str,
    enable_dimension_check: bool = True,
) -> List[str]:
    """
    严格实体差集 + 可选的事实维度覆盖缺口，合并去重。

    严格 DeltaE 优先；维度缺口作为补充，避免“实体已出现但缺属性”时
    只拿“开放时间”这类泛化词去 BM25 补召回。
    """
    missing = entity_difference(query, context_text)
    if enable_dimension_check:
        for gap in dimension_coverage_gaps(query, context_text):
            if gap not in missing:
                missing.append(gap)
    return missing[:6]


def context_char_length(context_items: Iterable[dict]) -> int:
    """上下文长度预算（按字符近似，避免引入 tokenizer 依赖）。"""
    total = 0
    for item in context_items or []:
        if isinstance(item, dict):
            total += len(str(item.get("content") or ""))
        else:
            total += len(str(item))
    return total


_CONTEXT_PRIORITY = {
    "key_fact": 0,
    "supplement": 0,
    "pdf_chunk": 1,
    "agent_fact": 1,
    "tool_excerpt": 1,
    "section_summary": 2,
}


def _context_item_length(item: dict) -> int:
    if not isinstance(item, dict):
        return len(str(item)) + 64
    content = str(item.get("content") or "")
    source = str(item.get("source") or "")
    node_id = str(item.get("node_id") or "")
    # 预留类型/节点/来源格式开销
    return len(content) + len(source) + len(node_id) + 64


def apply_context_budget(
    context_items: Iterable[dict],
    max_chars: int,
    formatter=None,
) -> tuple[List[dict], int]:
    """
    最终生成前的统一预算：
      - 优先保留 key_fact / supplement 原文事实；
      - 其次 PDF/Agent 原文；
      - 最后父节点摘要；
      - 返回 (selected_items, selected_chars)。

    不改变原始顺序，只按优先级挑选能放进预算的条目。
    """
    items = list(context_items or [])
    if not items:
        return [], 0
    if max_chars is None or max_chars <= 0:
        return items, context_char_length(items)

    selected_indices: set[int] = set()
    used = 0
    ordered = sorted(
        enumerate(items),
        key=lambda pair: (
            _CONTEXT_PRIORITY.get(
                str(pair[1].get("type") if isinstance(pair[1], dict) else ""),
                1,
            ),
            pair[0],
        ),
    )

    for index, item in ordered:
        length = len(formatter([item])) + (5 if selected_indices else 0) if formatter else _context_item_length(item)
        if used + length > max_chars:
            continue
        selected_indices.add(index)
        used += length

    if not selected_indices and formatter is None:
        # 预算极小时至少保留最高优先级的第一条，避免空上下文
        first = ordered[0][0]
        selected_indices.add(first)
        used = _context_item_length(items[first])

    selected = [item for index, item in enumerate(items) if index in selected_indices]
    return selected, used
