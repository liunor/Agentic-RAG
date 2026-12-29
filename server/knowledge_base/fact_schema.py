"""
专利 S2/S3 的事实切片数据结构与序列化工具。

专利中的核心结构：
  N = <T, M>
  M = <ID_parent, Tags_fact, V_embed, V_llm, H_facts>
  H_facts = [(事实类型, 事实内容文本, 原文溯源标识), ...]

本模块只依赖标准库，便于在入库、检索、评测等不同阶段复用。
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Dict, Iterable, List, Optional, Sequence


# =====================================================================
# 文旅关键事实五大维度
# =====================================================================
# 专利说明书提到"五大核心维度"，但没有给出可直接执行的枚举。
# 这里按专利背景技术中反复出现的票价、年代、地点、政策例外、数量单位
# 落成五个可配置维度，键名保持英文，展示名保持中文。
FACT_DIMENSIONS: Dict[str, str] = {
    "price": "价格票务",
    "time": "时间开放",
    "location": "地点交通",
    "policy": "政策规则",
    "quantity": "数量规格",
}

DEFAULT_FACT_TYPE = "general"

_LABEL_TO_KEY = {label: key for key, label in FACT_DIMENSIONS.items()}


def normalize_dimensions(tags: Iterable[Any] | None) -> List[str]:
    """把维度键名或中文展示名统一成去重后的英文键名列表。"""
    if not tags:
        return []
    if isinstance(tags, str):
        tags = re.split(r"[,，;；\s]+", tags)

    result: List[str] = []
    for raw in tags:
        tag = str(raw).strip()
        if not tag:
            continue
        key = tag if tag in FACT_DIMENSIONS else _LABEL_TO_KEY.get(tag)
        if key and key not in result:
            result.append(key)
    return result


def merge_dimensions(*groups: Iterable[Any] | None) -> List[str]:
    """合并多组维度，保持 FACT_DIMENSIONS 的稳定顺序。"""
    merged: set[str] = set()
    for group in groups:
        merged.update(normalize_dimensions(group))
    return [key for key in FACT_DIMENSIONS if key in merged]


def dimensions_to_str(tags: Iterable[Any] | None) -> str:
    """Chroma metadata 只稳定支持标量，这里统一存成逗号分隔字符串。"""
    return ",".join(normalize_dimensions(tags))


def parse_dimensions(value: Any) -> List[str]:
    """兼容 list / 逗号字符串 / None。"""
    if value is None:
        return []
    if isinstance(value, str):
        return normalize_dimensions(value)
    if isinstance(value, (list, tuple, set)):
        return normalize_dimensions(value)
    return []


# =====================================================================
# 事实切片
# =====================================================================
@dataclass
class FactSlice:
    """
    一条可溯源的关键事实。

    fact_type:     主事实维度（price/time/location/policy/quantity/general）
    content:       原文事实句，必须保留数字、单位、时间、地点、政策条件
    source:        原文溯源标识（通常是文献标题，不含书名号）
    score:         查询相关度打分（alpha * Sim + beta * EntityMatch）
    node_id:       来源节点 ID
    dimensions:    该句覆盖的全部事实维度
    sentence_index: 在来源节点中的句子序号
    scoring_method: 实际评分方式：cosine / lexical_fallback / lexical_no_embedding
    ner_backend:   实际 NER 后端：rules / jieba_pos+rules / pretrained:spacy 等
    """

    fact_type: str = DEFAULT_FACT_TYPE
    content: str = ""
    source: str = ""
    score: float = 0.0
    node_id: str = ""
    dimensions: List[str] = field(default_factory=list)
    sentence_index: int = -1
    scoring_method: str = ""
    ner_backend: str = ""

    def to_dict(self) -> Dict[str, Any]:
        dimensions = merge_dimensions(self.dimensions, [self.fact_type])
        return {
            "fact_type": self.fact_type or DEFAULT_FACT_TYPE,
            "content": self.content,
            "source": self.source,
            "score": round(float(self.score), 6),
            "node_id": self.node_id,
            "dimensions": dimensions,
            "sentence_index": self.sentence_index,
            "scoring_method": self.scoring_method,
            "ner_backend": self.ner_backend,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "FactSlice":
        dimensions = parse_dimensions(data.get("dimensions"))
        fact_type = str(data.get("fact_type") or (dimensions[0] if dimensions else DEFAULT_FACT_TYPE))
        return cls(
            fact_type=fact_type,
            content=str(data.get("content") or ""),
            source=str(data.get("source") or ""),
            score=float(data.get("score") or 0.0),
            node_id=str(data.get("node_id") or ""),
            dimensions=dimensions,
            sentence_index=int(data.get("sentence_index") or -1),
            scoring_method=str(data.get("scoring_method") or ""),
            ner_backend=str(data.get("ner_backend") or ""),
        )


# =====================================================================
# 序列化 / 反序列化
# =====================================================================
def serialize_facts(facts: Sequence[FactSlice | Dict[str, Any]] | None) -> str:
    """把 H_facts 序列化为 JSON 字符串，便于写入 docstore metadata。"""
    payload = []
    for fact in facts or []:
        if isinstance(fact, FactSlice):
            payload.append(fact.to_dict())
        elif isinstance(fact, dict):
            payload.append(FactSlice.from_dict(fact).to_dict())
    return json.dumps(payload, ensure_ascii=False)


def parse_facts(value: Any) -> List[FactSlice]:
    """兼容 JSON 字符串、list[dict]、list[FactSlice] 和脏数据。"""
    if not value:
        return []
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return []
        try:
            value = json.loads(text)
        except Exception:
            return []
    if isinstance(value, dict):
        # 兼容 {"facts": [...]} 形式
        value = value.get("facts", [])
    if not isinstance(value, (list, tuple)):
        return []

    facts: List[FactSlice] = []
    for item in value:
        if isinstance(item, FactSlice):
            facts.append(item)
        elif isinstance(item, dict):
            try:
                facts.append(FactSlice.from_dict(item))
            except Exception:
                continue
    return facts


# =====================================================================
# 供 Prompt / 工具展示
# =====================================================================
def _wrap_source(source: str) -> str:
    source = (source or "未知来源").strip()
    if source.startswith("《") and source.endswith("》"):
        return source
    return f"《{source}》"


def format_facts(facts: Sequence[FactSlice] | None, max_facts: Optional[int] = None) -> str:
    """把 H_facts 渲染成人类可读、带来源的事实清单。"""
    lines: List[str] = []
    for fact in facts or []:
        if max_facts is not None and len(lines) >= max_facts:
            break
        if not fact.content.strip():
            continue
        label = FACT_DIMENSIONS.get(fact.fact_type)
        if not label:
            label = "通用事实" if fact.fact_type in (None, "", DEFAULT_FACT_TYPE) else fact.fact_type
        lines.append(f"- [{label}] {fact.content.strip()} [来源: {_wrap_source(fact.source)}]")
    return "\n".join(lines)
