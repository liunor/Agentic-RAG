"""
专利 S2 的“检索 / 生成双视角”元数据掩码。

专利要求：
  - 结构化标签（地点、朝代、事实维度、关键词等）暴露给 Embedding，对 LLM 屏蔽；
  - 宏观摘要、关键事实暴露给 LLM，对 Embedding 屏蔽；
  - 两套视图不能互相污染。

工程实现：
  - 统一通过 LlamaIndex 的 excluded_embed_metadata_keys / excluded_llm_metadata_keys
    在“向量化之前”生效；
  - 所有生成入口通过 build_llm_view() 获取一致的 V_llm；
  - 所有向量入口通过 build_embed_view() 获取一致的 V_embed。

注意：掩码必须在 VectorStoreIndex 生成向量之前设置，否则向量已经
按旧视图算完，再改 excluded_* 不会回溯重算。
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, List

from llama_index.core.schema import BaseNode, MetadataMode


# =====================================================================
# 双视图字段策略
# =====================================================================
# V_embed：保留标题、文件名、关键词、事实维度标签等结构化检索诱饵；
# 隐藏摘要、问答、关键事实、内部打分等“生成侧”字段，避免向量语义偏移。
EMBED_EXCLUDED_KEYS: List[str] = [
    "section_summary",
    "prev_section_summary",
    "next_section_summary",
    "questions_this_excerpt_can_answer",
    "key_facts",
    "bubbled_snippets",
    "fact_slices",
    "_raw_dense_score",
    "_child_raw_scores",
    "_retrieval_trace",
    "_child_retrieval_trace",
    "_fact_extraction_error",
]

# V_llm：隐藏关键词、事实维度标签等结构化检索特征，避免 Token 膨胀；
# 保留 section_summary（父节点宏观摘要）作为生成侧背景。
# key_facts / bubbled_snippets 由工具层显式渲染 【关键事实】 块，
# 不在 metadata 自动拼接中重复出现。
LLM_EXCLUDED_KEYS: List[str] = [
    "excerpt_keywords",
    "fact_tags",
    "prev_section_summary",
    "next_section_summary",
    "questions_this_excerpt_can_answer",
    "key_facts",
    "bubbled_snippets",
    "fact_slices",
    "_raw_dense_score",
    "_child_raw_scores",
    "_retrieval_trace",
    "_child_retrieval_trace",
    "_fact_extraction_error",
]


def apply_view_masks(nodes: Iterable[BaseNode]) -> None:
    """
    给节点设置双视角掩码。必须在向量化之前调用。

    这里采用“规范化覆盖”而不是简单并集：旧版本曾把 section_summary
    同时排除在 LLM 视图之外，若只做并集，旧索引会继续隐藏父节点摘要，
    与本专利“摘要暴露给 LLM、对 Embedding 屏蔽”的目标冲突。
    """
    for node in nodes:
        node.excluded_embed_metadata_keys = list(EMBED_EXCLUDED_KEYS)
        node.excluded_llm_metadata_keys = list(LLM_EXCLUDED_KEYS)


def build_embed_view(node: BaseNode) -> str:
    """V_embed：用于向量化的节点文本。"""
    return node.get_content(metadata_mode=MetadataMode.EMBED)


def build_llm_view(node: BaseNode) -> str:
    """V_llm：送入生成模型的节点文本。"""
    return node.get_content(metadata_mode=MetadataMode.LLM)


def build_text_only(node: BaseNode) -> str:
    """纯正文，不含任何 metadata，用于事实抽取/关键词匹配。"""
    return node.get_content(metadata_mode=MetadataMode.NONE)


@dataclass
class ViewSequences:
    """专利 S21/S22 的显式双输入序列与对应布尔掩码结果。"""

    embed_sequence: str
    llm_sequence: str
    embed_keys: List[str]
    llm_keys: List[str]


def build_view_sequences(node: BaseNode) -> ViewSequences:
    """
    显式构造：
      S_embed = T ⊕ {Value(u) | u ∈ M, f_embed(u)=1}
      S_llm   = T ⊕ {Value(u) | u ∈ M, f_llm(u)=1}

    LlamaIndex 的 get_content(EMBED/LLM) 正是按 excluded_*_metadata_keys
    实现同一语义；这里把两套序列和掩码结果显式返回，便于审计/测试。
    """
    metadata = node.metadata or {}
    # 确保显式序列与常量掩码一致（旧索引可能带着历史 excluded_*）
    apply_view_masks([node])
    embed_keys = [key for key in metadata if key not in EMBED_EXCLUDED_KEYS]
    llm_keys = [key for key in metadata if key not in LLM_EXCLUDED_KEYS]
    return ViewSequences(
        embed_sequence=node.get_content(metadata_mode=MetadataMode.EMBED),
        llm_sequence=node.get_content(metadata_mode=MetadataMode.LLM),
        embed_keys=embed_keys,
        llm_keys=llm_keys,
    )
