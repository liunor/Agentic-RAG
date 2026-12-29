"""
RAG Agent 工具层。

按专利 S2/S3 调整：
  - preview_docs 返回 parent 折叠时绑定的 H_facts；
  - read_chunk 返回 V_llm 视图，并在读取叶子时回溯父节点摘要与 H_facts；
  - maps_context 使用确定性 BM25 补召回；
  - smart_search 保留同一套事实渲染。
"""
from __future__ import annotations

import asyncio
from typing import List

from langchain_core.tools import ToolException, tool
from llama_index.core.schema import MetadataMode, NodeRelationship

from server.knowledge_base.fact_schema import FactSlice, format_facts, parse_facts
from server.knowledge_base.handler import kb_handler
from server.pdf_rag.layer4_tools.pdf_tools import PDF_TOOLS


# =====================================================================
# 展示辅助
# =====================================================================
def _summary(metadata: dict) -> str:
    return str(
        metadata.get("section_summary")
        or metadata.get("summary")
        or "无摘要"
    )


def _facts_block(facts: List[FactSlice]) -> str:
    if not facts:
        return ""
    rendered = format_facts(facts)
    return f"\n【关键事实（折叠前保留的原文证据）】\n{rendered}" if rendered else ""


def _parent_facts(node) -> tuple[str, List[FactSlice]]:
    """读取叶子的父节点宏观摘要与 H_facts。"""
    parent_id = (node.metadata or {}).get("parent_id")
    if not parent_id:
        parent_rel = node.relationships.get(NodeRelationship.PARENT)
        parent_id = parent_rel.node_id if parent_rel else ""

    if not parent_id:
        return "", []

    try:
        # 优先取最近一次折叠时携带 H_facts 的父节点副本
        parent = kb_handler.get_parent_copy(parent_id)
        if parent is None:
            if not kb_handler.index:
                kb_handler.initialize()
            parent = kb_handler.index.docstore.get_node(parent_id)
    except Exception:
        return [], []

    if parent is None:
        return "", []

    summary = str(parent.metadata.get("section_summary") or "")
    facts = parse_facts(parent.metadata.get("key_facts"))
    return summary, facts


# =====================================================================
# 预览搜索
# =====================================================================
@tool
async def preview_docs(
    query: str,
    query_type: str = "mixed",
    visited_node_ids: list[str] = None,
) -> str:
    """
    【步骤 1：查阅目录、摘要与关键事实】
    当需要检索信息时，必须先调用此工具。
    它返回高度相关片段的 Node_ID、标题、摘要，以及父节点折叠前绑定的
    【关键事实】。关键事实来自原文，包含数字、单位、时间、地点、政策条件，
    优先级高于摘要，禁止改写或省略。

    参数 query_type：系统已在提示中告知本次检索分辨率（macro/micro/mixed），
    请直接填入。visited_node_ids 用于过滤已精读节点。
    """
    print(f"\n   [Tool] 1. 预览搜索: '{query}' (分辨率: {query_type})")
    visited = set(visited_node_ids or [])

    try:
        nodes = await asyncio.to_thread(
            kb_handler.retrieve_with_rerank,
            query_str=query,
            top_k=20,
            rerank_top_n=10,
            query_type=query_type,
        )
    except Exception as e:
        return f"预览失败: {e}"

    if not nodes:
        return "未找到相关文档，请更换提示词。"

    results: List[str] = []
    valid_count = 0

    for node_with_score in nodes:
        node = node_with_score.node
        node_id = node.node_id
        if node_id in visited:
            continue

        metadata = node.metadata or {}
        title = metadata.get("document_title") or metadata.get("file_name") or "未知文献"
        summary = _summary(metadata)
        facts = parse_facts(metadata.get("key_facts"))
        facts_text = _facts_block(facts)

        # 兼容旧字段：如果没有结构化 H_facts，但有待透传片段，也展示出来
        if not facts_text and metadata.get("bubbled_snippets"):
            facts_text = f"\n【高光片段】\n{metadata.get('bubbled_snippets')}"

        node_kind = "宏观父节点" if node.relationships.get(NodeRelationship.CHILD) else "叶子片段"
        results.append(
            f"--- 预览选项 {valid_count + 1} ---\n"
            f"Node_ID: {node_id}\n"
            f"节点类型: {node_kind}\n"
            f"标题: {title}\n"
            f"摘要: {summary}{facts_text}\n"
        )

        valid_count += 1
        if valid_count >= 5:
            break

    if not results:
        return "相关节点均已精读，请基于已有资料作答，或更换检索词。"

    threat_prompt = (
        "\n\n【系统强制指令】：以上仅为目录摘要与折叠前保留的关键事实。\n"
        "1. 你必须挑选至少 2-3 个相关的 Node_ID，并立刻调用 `read_chunk` 获取完整正文。\n"
        "2. 如果【关键事实】中已经出现数字、单位、时间、地点、政策条件，最终回答必须原样保留，"
        "严禁改写成“大约”“若干”“通常”等模糊表述。\n"
        "3. 如果企图只用摘要敷衍回答，你将被判官熔断并判定为幻觉！"
    )

    return "\n".join(results) + threat_prompt


# =====================================================================
# 精读正文
# =====================================================================
@tool
async def read_chunk(node_id: str) -> str:
    """
    【步骤 2：精读正文】
    在 preview_docs 提供 Node_ID 后，调用此工具读取该片段的 V_llm 视图。
    如果传入的是叶子节点，会同时回溯其父节点的宏观摘要与折叠前绑定的
    关键事实，防止父节点摘要替换导致底层事实丢失。
    """
    print(f"\n   [Tool] 2. 精读节点: '{node_id}'")
    try:
        if not kb_handler.index:
            kb_handler.initialize()
        node = kb_handler.get_parent_copy(node_id)
        if node is None:
            node = kb_handler.index.docstore.get_node(node_id)
        if node is None:
            raise ToolException(f"读取失败: 未找到 Node_ID={node_id}")
        raw_content = node.get_content(metadata_mode=MetadataMode.NONE)
    except ToolException:
        raise
    except Exception as e:
        raise ToolException(f"读取失败: {e}") from e

    if not raw_content or not raw_content.strip():
        raise ToolException(f"读取失败: Node_ID={node_id} 没有正文")

    try:
        content = node.get_content(metadata_mode=MetadataMode.LLM)
    except Exception:
        content = raw_content

    metadata = node.metadata or {}
    title = metadata.get("document_title") or metadata.get("file_name") or "未知文献"
    keywords = metadata.get("excerpt_keywords", "暂无关联概念")

    facts = parse_facts(metadata.get("key_facts"))
    parent_summary = ""
    if not facts:
        parent_summary, facts = _parent_facts(node)

    blocks = [
        f"【文献溯源标志】：{title}",
        f"【正文事实（V_llm）】：\n{content}",
    ]

    if parent_summary:
        blocks.append(f"【父节点宏观摘要】：\n{parent_summary}")

    if facts:
        blocks.append(f"【关键事实绑定（H_facts）】：\n{format_facts(facts)}")

    blocks.append(
        "【系统提示：后续补召回】\n"
        "如果当前资料仍不足以完全回答问题，系统会根据缺失实体自动执行 "
        "BM25 确定性补召回，你无需手动调用额外工具。\n"
        f"可选关联实体：[{keywords}]"
    )

    return "\n\n".join(blocks)


read_chunk.handle_tool_error = True


# =====================================================================
# 确定性补召回（供系统节点调用，不再直接暴露给 Agent）
# =====================================================================
def maps_context(entity: str) -> str:
    """
    后台专用的实体补召回引擎。

    对应专利 S33/S34：用缺失实体在全量非结构化库上做 BM25，
    返回最高分的跨文档原文段落作为补充线索。
    """
    print(f"\n   [System] 触发后台实体补召回: '{entity}'...")
    results = kb_handler.supplement_by_entities(
        entities=[entity],
        top_k_per_entity=3,
        max_total=3,
    )
    if not results:
        return f"补召回失败：未能在全量数据库中找到包含 '{entity}' 的原文段落。"

    parts: List[str] = []
    for idx, item in enumerate(results, start=1):
        parts.append(
            f"【补召回资料 {idx}】来源《{item['source']}》 / Node_ID={item['node_id']}\n"
            f"{item['content'][:1200]}"
        )
    return "\n\n".join(parts)


# 主链路固定使用 preview_docs + read_chunk：
# preview_docs 内部走 handler 的稠密+BM25+RRF+折叠前事实绑定，
# 与专利 S2 的确定性检索/折叠流程一致；smart_search 仅作为
# 多路 Query 改写的实验开关，不进入默认 RAG_TOOLS。
# PDF 专属工具与主知识库并行挂载：PDF 有独立索引和独立的
# 页码/表格/图表溯源能力，Agent 根据问题类型选择工具。
RAG_TOOLS = [preview_docs, read_chunk, *PDF_TOOLS]


# =====================================================================
# 增强检索（保留 Query Router 能力，当前主链路未强制使用）
# =====================================================================
@tool
async def smart_search(
    query: str,
    query_type: str = "mixed",
    force_strategy: str = "",
) -> str:
    """
    【智能检索 — 带自动 Query 改写】
    自动识别查询类型并选择最优改写策略，多路检索后用 RRF 合并。
    返回与 preview_docs 对齐的 Node_ID、摘要与关键事实。
    """
    print(f"\n   [Tool] smart_search: '{query}' (type={query_type})")

    from server.knowledge_base.query_router import get_router

    router = get_router(auto_classify=True)
    force = force_strategy if force_strategy in {
        "simple", "factual", "multi_angle", "complex", "background"
    } else None

    try:
        merged_nodes, rewrite_result, detected_type = await router.route_and_retrieve(
            query=query,
            top_k=12,
            query_type=query_type,
            force_strategy=force,
        )
    except Exception as e:
        return f"智能检索失败: {e}，请改用 preview_docs 工具。"

    if not merged_nodes:
        return "未找到相关文档，请更换提示词。"

    results: List[str] = []
    for i, node_with_score in enumerate(merged_nodes[:6]):
        node = node_with_score.node if hasattr(node_with_score, "node") else node_with_score
        metadata = node.metadata or {}
        title = metadata.get("document_title") or metadata.get("file_name") or "未知文献"
        summary = _summary(metadata)
        facts_text = _facts_block(parse_facts(metadata.get("key_facts")))
        if not facts_text and metadata.get("bubbled_snippets"):
            facts_text = f"\n【高光片段】\n{metadata.get('bubbled_snippets')}"

        results.append(
            f"--- 结果 {i + 1} ---\n"
            f"Node_ID: {node.node_id}\n"
            f"标题: {title}\n"
            f"摘要: {summary}{facts_text}\n"
        )

    strategy_info = (
        f"\n【检索策略】自动识别类型: {detected_type} | "
        f"实际策略: {rewrite_result.strategy} | "
        f"规范化: '{rewrite_result.original_query}' → '{rewrite_result.primary_query}'"
    )

    threat_prompt = (
        "\n\n【系统强制指令】以上仅为摘要与关键事实，必须选择至少 2-3 个相关 Node_ID "
        "并立刻调用 read_chunk 获取完整正文后再回答！"
    )

    return "\n".join(results) + strategy_info + threat_prompt


RAG_TOOLS_ENHANCED = [smart_search, read_chunk, *PDF_TOOLS]
