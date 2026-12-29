"""
RAG 子图节点。

按专利 S2/S3 改造：
  - rag_retrieve：Agent 精读 + 系统确定性检索并行，把父节点 H_facts 注入上下文；
  - grader：改为确定性置信度门控 P_conf = Mean - lambda * Var；
  - graph_leap：按实体差集 DeltaE 执行 BM25 确定性补召回，带预算、去重、停条件；
  - force_prompt：上下文不足时的兜底生成。

原来的 LLM Grader 只保留在 prompts.yaml 中作为可选资产，不再参与主路由。
"""
from __future__ import annotations

import asyncio
import json
import math
import re
from typing import Dict, List

from pydantic import BaseModel, Field
from langgraph.prebuilt import create_react_agent
from langchain_core.prompts import ChatPromptTemplate
from llama_index.core import Settings
from llama_index.core.schema import MetadataMode, NodeRelationship, TextNode

from configs.settings import settings
from configs.prompt_loader import get_prompt
from server.tools.rag_tools import RAG_TOOLS, smart_search
from server.tools.mcp_tools import web_search
from server.agent.state import RagInternalState
from server.agent.llm_factory import get_rag_llm, get_rag_retrieve_llm
from server.knowledge_base.handler import (
    kb_handler,
    reset_request_parent_facts,
    set_request_parent_facts,
)
from server.knowledge_base.fact_extractor import classify_text_dimensions, select_top_k_facts
from server.knowledge_base.fact_schema import parse_facts
from server.knowledge_base.views import apply_view_masks
from server.pdf_rag.pdf_handler import pdf_kb
from server.patent_trace import record, current_trace
from server.knowledge_base.confidence import (
    apply_context_budget,
    compute_confidence,
    context_char_length,
    find_missing_entities,
)


# 这些工具的输出属于“可精读正文/原文证据”，需要进入结构化事实提取。
# preview_docs 是目录，不在此列；PDF 的 read_page/extract_table/
# analyze_chart/quote_source 都携带原文或结构化内容，必须收集。
CONTENT_TOOL_NAMES = {
    "read_chunk",
    "search_pdf",
    "read_page",
    "extract_table",
    "analyze_chart",
    "quote_source",
}

# search_pdf 只返回预览；这些工具才算“精读正文”，用于物理锁判定。
DEEP_READ_TOOL_NAMES = {
    "read_chunk",
    "read_page",
    "extract_table",
    "analyze_chart",
    "quote_source",
}


# =====================================================================
# 结构化事实提取（Agent 精读后的二次提炼）
# =====================================================================
class Finding(BaseModel):
    fact: str = Field(description="极度精简的核心事实陈述，字数少一点，绝对不要包含任何修饰语")
    source: str = Field(description="完全照抄原文的【文献溯源标志】，不要加书名号")


class ResearchOutput(BaseModel):
    findings: List[Finding] = Field(description="本次检索发现的所有事实列表")


# =====================================================================
# 上下文组装
# =====================================================================
def _source_title(node) -> str:
    metadata = getattr(node, "metadata", {}) or {}
    return str(
        metadata.get("document_title")
        or metadata.get("file_name")
        or metadata.get("title")
        or "未知文献"
    )


def _doc_id_from_metadata(metadata: dict) -> str:
    metadata = metadata or {}
    return str(
        metadata.get("doc_id")
        or metadata.get("db_id")
        or metadata.get("file_path")
        or metadata.get("file_name")
        or ""
    )


def _resolve_tool_doc_id(args: dict, parent_snapshot: dict) -> str:
    """从 read_chunk / PDF 工具参数和 Node_ID 直接解析 doc_id。"""
    args = args or {}
    doc_id = str(args.get("doc_id") or "")
    if doc_id:
        return doc_id

    node_id = str(args.get("node_id") or "")
    if node_id:
        parent = parent_snapshot.get(node_id)
        if parent is not None:
            return _doc_id_from_metadata(getattr(parent, "metadata", {}) or {})
        return kb_handler.get_node_doc_id(node_id)

    chunk_id = str(args.get("chunk_id") or "")
    if chunk_id:
        node = kb_handler._bm25_nodes.get(f"pdf:{chunk_id}")
        if node is not None:
            return _doc_id_from_metadata(getattr(node, "metadata", {}) or {})
        try:
            chunk = pdf_kb.get_chunk_by_id(chunk_id)
            if chunk:
                return _doc_id_from_metadata(chunk.get("metadata") or {})
        except Exception:
            pass
    return ""


def format_context(rag_context_list: list) -> str:
    if not rag_context_list:
        return "无任何有效检索信息。"

    parts: List[str] = []
    for item in rag_context_list:
        if isinstance(item, dict):
            content = str(item.get("content") or "").strip()
            if not content:
                continue
            source = str(item.get("source") or "未知")
            if not (source.startswith("《") and source.endswith("》")):
                source = f"《{source}》"
            evidence_type = str(item.get("type") or "证据")
            fact_type = str(item.get("fact_type") or "")
            if fact_type:
                evidence_type = f"{evidence_type}/{fact_type}"
            if item.get("cross_doc"):
                evidence_type = f"{evidence_type}-跨文档"
            node_id = str(item.get("node_id") or "-")

            display_content = content
            if item.get("type") == "supplement" and item.get("entity"):
                display_content = (
                    f"【补充线索·缺失实体：{item.get('entity')}】\n{content}"
                )

            parts.append(
                f"[{evidence_type}] {display_content} "
                f"[节点: {node_id}] [来源: {source}]"
            )
        else:
            text = str(item).strip()
            if text:
                parts.append(text)

    return "\n---\n".join(parts) if parts else "无任何有效检索信息。"


def _normalize_content(text: str) -> str:
    return re.sub(r"\s+", "", str(text or ""))[:300]


def _dedupe_context(existing: list, new_items: list) -> list:
    """只返回相对于 existing 的新增条目，配合 operator.add reducer 使用。"""
    seen = {_normalize_content(item.get("content")) for item in existing or []}
    result: List[dict] = []
    for item in new_items:
        key = _normalize_content(item.get("content"))
        if not key or key in seen:
            continue
        seen.add(key)
        result.append(item)
    return result


def _collect_deterministic_context(nodes: list) -> tuple[List[dict], Dict[str, float]]:
    """
    从确定性检索结果中提取：
      1. 父节点宏观摘要；
      2. 父节点 H_facts（折叠前按 query 抽取的原文事实）；
      3. 命中叶子的原始稠密余弦分数，供 P_conf 使用。
    """
    entries: List[dict] = []
    raw_scores: Dict[str, float] = {}

    for node_with_score in nodes or []:
        node = getattr(node_with_score, "node", node_with_score)
        metadata = getattr(node, "metadata", {}) or {}
        is_parent = bool(node.relationships.get(NodeRelationship.CHILD))

        if is_parent:
            try:
                child_scores = json.loads(metadata.get("_child_raw_scores") or "{}")
            except Exception:
                child_scores = {}
            for node_id, score in child_scores.items():
                try:
                    raw_scores[str(node_id)] = float(score)
                except (TypeError, ValueError):
                    continue

            summary = str(metadata.get("section_summary") or "").strip()
            if summary:
                entries.append(
                    {
                        "content": f"【章节宏观摘要】{summary}",
                        "source": _source_title(node),
                        "type": "section_summary",
                        "node_id": node.node_id,
                        "doc_id": _doc_id_from_metadata(metadata),
                    }
                )
        else:
            score = metadata.get("_raw_dense_score")
            if score is not None:
                try:
                    raw_scores[str(node.node_id)] = float(score)
                except (TypeError, ValueError):
                    pass

        for fact in parse_facts(metadata.get("key_facts")):
            if not fact.content.strip():
                continue
            entries.append(
                {
                    "content": fact.content,
                    "source": fact.source or _source_title(node),
                    "type": "key_fact",
                    "fact_type": fact.fact_type,
                    "node_id": fact.node_id or node.node_id,
                    "doc_id": _doc_id_from_metadata(metadata),
                    "scoring_method": fact.scoring_method,
                    "ner_backend": fact.ner_backend,
                }
            )

    return entries, raw_scores


def _pdf_source_label(metadata: dict) -> str:
    """把 PDF chunk 的 file/page/section 拼成可溯源的来源标签。"""
    metadata = metadata or {}
    title = str(
        metadata.get("file_name")
        or metadata.get("document_title")
        or metadata.get("doc_id")
        or "PDF 文档"
    )
    page = metadata.get("page_num")
    section = metadata.get("section_str")
    if not section:
        section_path = metadata.get("section_path") or []
        if isinstance(section_path, (list, tuple)):
            section = " > ".join(str(item) for item in section_path)
        elif section_path:
            section = str(section_path)
    suffix = f" 第{page}页" if page else ""
    if section:
        suffix += f" | {section}"
    return f"{title}{suffix}"


def _text_cosines(query: str, texts: List[str]) -> List[float | None] | None:
    """
    S31 统一余弦口径：与主知识库命中叶子使用同一 embedding model、
    同一 query、同一余弦函数；计算失败返回 None，绝不写 0.0。
    """
    if not texts or Settings.embed_model is None:
        return None

    try:
        query_vec = Settings.embed_model.get_text_embedding(query)
        try:
            vectors = Settings.embed_model.get_text_embedding_batch(
                texts, show_progress=False
            )
        except TypeError:
            vectors = Settings.embed_model.get_text_embedding_batch(texts)
    except Exception as e:
        print(f"[RAG Agent] PDF 余弦计算失败: {e}")
        return None

    if len(vectors) != len(texts):
        return None

    def cosine(vec_a, vec_b):
        if not vec_a or not vec_b or len(vec_a) != len(vec_b):
            return None
        dot = sum(float(a) * float(b) for a, b in zip(vec_a, vec_b))
        norm_a = math.sqrt(sum(float(a) * float(a) for a in vec_a))
        norm_b = math.sqrt(sum(float(b) * float(b) for b in vec_b))
        if norm_a <= 0 or norm_b <= 0:
            return None
        return dot / (norm_a * norm_b)

    if not query_vec:
        return None
    return [
        cosine(query_vec, vector) if vector else None
        for vector in vectors
    ]


async def _collect_pdf_context(
    query: str,
    cfg: dict,
) -> tuple[List[dict], Dict[str, float]]:
    """
    把 PDF 独立索引也接入专利 S3：
      - PDF chunk 的向量相似度进入原始分数池；
      - PDF chunk 原文按同一套 Top-K 事实打分抽取 H_facts；
      - 结果与主知识库上下文合并，供 S4 生成。
    PDF 的 page/table/chart/quote 精读仍由 Agent 的 PDF 工具完成。
    """
    entries: List[dict] = []
    raw_scores: Dict[str, float] = {}

    try:
        results = await asyncio.to_thread(
            pdf_kb.search,
            query,
            int(cfg.get("pdf_top_k", 6)),
        )
    except Exception as e:
        print(f"[RAG Agent] PDF 确定性检索失败（不影响主知识库）: {e}")
        return entries, raw_scores

    if not results:
        return entries, raw_scores

    pdf_specs: List[tuple[str, str, dict, str]] = []
    for result in results:
        text = str(result.get("text") or "").strip()
        if not text:
            continue
        metadata = dict(result.get("metadata") or {})
        source = _pdf_source_label(metadata)
        chunk_id = str(result.get("chunk_id") or "")
        if not chunk_id:
            continue
        pdf_specs.append((f"pdf:{chunk_id}", text, metadata, source))

    if not pdf_specs:
        return entries, raw_scores

    pdf_nodes: List[TextNode] = []
    for pdf_id, text, metadata, source in pdf_specs:
        node = TextNode(text=text, id_=pdf_id)
        node.metadata = {
            **metadata,
            "source_type": "pdf",
            "document_title": source,
        }
        pdf_nodes.append(node)

    if not pdf_nodes:
        return entries, raw_scores

    # 与主知识库一致：先应用双视角掩码，再按 V_embed 计算 query 余弦。
    apply_view_masks(pdf_nodes)
    pdf_cosines = (
        _text_cosines(
            query,
            [node.get_content(metadata_mode=MetadataMode.EMBED) for node in pdf_nodes],
        )
        if cfg.get("include_pdf_in_confidence", False)
        else None
    )
    if pdf_cosines is not None:
        for node, cosine in zip(pdf_nodes, pdf_cosines):
            if cosine is not None:
                raw_scores[node.node_id] = cosine

    pdf_doc_ids = {
        node.node_id: _doc_id_from_metadata(node.metadata) for node in pdf_nodes
    }

    facts = select_top_k_facts(
        query=query,
        nodes=pdf_nodes,
        top_k=int(cfg.get("top_k_facts", 5)),
        alpha=float(cfg.get("alpha", 0.65)),
        beta=float(cfg.get("beta", 0.35)),
        density_scale=float(cfg.get("entity_density_scale", 1.0)),
        embed_model=(
            Settings.embed_model
            if cfg.get("use_embedding_similarity", True)
            else None
        ),
        max_sentences_per_node=int(cfg.get("max_sentences_per_node", 80)),
        max_nodes=int(cfg.get("max_fact_nodes", 8)),
    )

    if facts:
        for fact in facts:
            entries.append(
                {
                    "content": fact.content,
                    "source": fact.source or "PDF 文档",
                    "type": "key_fact",
                    "fact_type": fact.fact_type,
                    "node_id": fact.node_id,
                    "doc_id": pdf_doc_ids.get(fact.node_id, ""),
                }
            )
    else:
        # 没有可抽取事实时，保留短预览，避免 PDF 证据完全丢失
        for node in pdf_nodes[:3]:
            entries.append(
                {
                    "content": node.get_content()[:800],
                    "source": node.metadata.get("document_title") or "PDF 文档",
                    "type": "pdf_chunk",
                    "node_id": node.node_id,
                    "doc_id": pdf_doc_ids.get(node.node_id, ""),
                }
            )

    return entries, raw_scores


# =====================================================================
# RAG 检索节点
# =====================================================================
async def rag_retrieve_node(state: RagInternalState) -> dict:
    print(
        f"\n[RAG Agent] 启动深度检索循环 "
        f"(当前尝试次数: {state.get('rag_loop_count', 0) + 1})"
    )

    query = state.get("query", "")
    query_type = state.get("query_type", "mixed")
    user_query = state.get("user_query") or query
    cfg = settings.rag_fact_config
    history_visited = state.get("visited_nodes", [])
    history_notice = (
        f"\n【最高警告：以下 Node_ID 已被精读，严禁重复读取】：{', '.join(history_visited)}"
        if history_visited
        else ""
    )
    rag_judgement_reason = state.get("rag_judgement_reason", "")

    # ==== 1) 系统确定性检索：保证 H_facts 一定进入上下文 ====
    retrieval_nodes: list = []
    groups = {} if current_trace.get() is not None else None
    retrieval_error = ""
    try:
        retrieval_nodes = await asyncio.to_thread(
            kb_handler.retrieve_with_rerank,
            query,
            max(1, min(20, int(settings.rag_fact_config.get("top_k", 5)))),
            max(1, min(20, int(settings.rag_fact_config.get("top_k", 5)))),
            query_type,
            **({"trace_groups": groups} if groups is not None else {}),
        )
    except Exception as e:
        retrieval_error = "确定性检索失败，继续精读"
        print(f"[RAG Agent] 确定性检索失败，继续使用 Agent 精读结果: {e}")

    deterministic_context, raw_scores = _collect_deterministic_context(retrieval_nodes)
    if groups is not None:
        record("retrieval", query, task=state.get("task_id"), reason=retrieval_error,
               round=state.get("rag_loop_count", 0) + 1,
               groups=[] if retrieval_error else list(groups.values()))
    retrieval_trace = {"stage": "retrieval", "nodes": [{"node_id": n.node_id, "score": n.score, "metadata": dict(n.node.metadata)} for n in retrieval_nodes], "leaf_cosines": raw_scores.copy()}
    # PDF 独立索引也并入确定性检索：相似度进入 P_conf，原文事实进入 H_facts。
    try:
        pdf_context, pdf_scores = await _collect_pdf_context(query, cfg)
    except Exception as e:
        print(f"[RAG Agent] PDF 上下文组装失败（不影响主知识库）: {e}")
        pdf_context, pdf_scores = [], {}
    deterministic_context.extend(pdf_context)
    # 默认 S31 只用主知识库层级树的命中叶子余弦；PDF 只作证据。
    # 若显式开启，PDF 也使用同一 cosine 口径并入置信度。
    if cfg.get("include_pdf_in_confidence", False):
        raw_scores.update(pdf_scores)

    has_key_facts = any(
        item.get("type") == "key_fact" for item in deterministic_context
    )

    # 来源名 -> 文档 ID，供 Agent 提炼事实回填 doc_id（跨文档补召回判定用）
    source_doc_map: Dict[str, str] = {}
    for node_with_score in retrieval_nodes:
        node = getattr(node_with_score, "node", node_with_score)
        source_doc_map[_source_title(node)] = _doc_id_from_metadata(
            getattr(node, "metadata", {}) or {}
        )
    for entry in pdf_context:
        source = str(entry.get("source") or "")
        if source and entry.get("doc_id"):
            source_doc_map[source] = str(entry["doc_id"])

    # ==== 2) Agent 精读：保留原有 ReAct 工具链 ====
    agent_llm = get_rag_llm()
    extract_llm = get_rag_retrieve_llm()

    rag_prompt_template = get_prompt("rag_agent")
    formatted_prompt = rag_prompt_template.format(
        judgement_reason_str=rag_judgement_reason or "无"
    )

    # 默认是专利的确定性检索工具链；多路 Query 改写由配置显式开启，
    # 避免默认链路引入额外 LLM 改写开销与不确定性。
    active_tools = list(RAG_TOOLS)
    if cfg.get("use_smart_search", False):
        active_tools.append(smart_search)

    rag_app = create_react_agent(
        agent_llm,
        tools=active_tools,
        prompt=formatted_prompt,
    )

    tool_contents: List[dict] = []
    current_ids: List[str] = []
    structured_context: List[dict] = []

    inputs = {
        "messages": [
            (
                "user",
                f"【用户原始问题】\n{user_query}\n\n"
                f"【当前子任务】\n{query}\n"
                f"【系统指定检索分辨率】：query_type=\"{query_type}\"\n"
                f"{history_notice}\n"
                "提示：preview_docs 返回的【关键事实】是折叠前保留的原文证据，"
                "必须优先采用；尽力搜索即可，严禁死循环。",
            )
        ]
    }

    # 本次 query 的父节点 H_facts 快照；read_chunk 在同一异步上下文读取，
    # 请求结束立即 reset，避免不同请求命中同一 parent_id 时串用事实。
    parent_snapshot = {}
    for node_with_score in retrieval_nodes:
        node = getattr(node_with_score, "node", node_with_score)
        if node.relationships.get(NodeRelationship.CHILD):
            parent_snapshot[str(node.node_id)] = node

    parent_token = set_request_parent_facts(parent_snapshot)
    try:
        response_state = await rag_app.ainvoke(inputs, config={"recursion_limit": 10})

        deep_read_seen = False
        # tool_call_id -> args：把 read_chunk 的 Node_ID / PDF 工具的 doc_id
        # 直接随工具结果传下去，不再只靠模型返回的标题反查文档。
        tool_call_args = {}
        read_chunk_attempted = False
        for msg in response_state["messages"]:
            for tool_call in getattr(msg, "tool_calls", []) or []:
                tool_call_args[tool_call.get("id")] = tool_call.get("args") or {}
                if tool_call.get("name") == "read_chunk":
                    read_chunk_attempted = True

        for msg in response_state["messages"]:
            if (
                getattr(msg, "type", "") == "tool"
                and getattr(msg, "name", "") in CONTENT_TOOL_NAMES
                and getattr(msg, "status", "success") != "error"
                and msg.content
            ):
                args = tool_call_args.get(getattr(msg, "tool_call_id", ""), {})
                node_id = str(args.get("node_id") or args.get("chunk_id") or "")
                tool_contents.append(
                    {
                        "content": msg.content,
                        "node_id": node_id,
                        "doc_id": _resolve_tool_doc_id(args, parent_snapshot),
                    }
                )
                if getattr(msg, "name", "") in DEEP_READ_TOOL_NAMES:
                    deep_read_seen = True
                if msg.name == "read_chunk" and node_id:
                    current_ids.append(node_id)

        expanded_visited = set(history_visited) | set(current_ids)
        # read_chunk 和 PDF 精读工具都算“看过正文”；search_pdf 只算预览。
        has_deep_read = (
            deep_read_seen
            or len(current_ids) > 0
            or state.get("has_deep_read", False)
        )

        if tool_contents:
            structured_llm = extract_llm.with_structured_output(ResearchOutput)
            sem = asyncio.Semaphore(2)

            async def extract_single_chunk(chunk_content: str):
                async with sem:
                    extraction_prompt = (
                        "你是一个无情的 JSON 数据提取机器。请阅读以下文献片段，提取核心事实。\n"
                        "【最高红线警告】：\n"
                        "1. 绝对禁止写过渡句，只要极度精简的短句。\n"
                        "2. 每一个事实必须配备对应的【文献溯源标志】；"
                        "如果片段来自 PDF，来源必须包含文件名 + 页码/章节。\n"
                        "3. 数字、单位、时间、地点、政策例外条件必须原样保留。\n"
                        f"【原始文献片段】\n{chunk_content}"
                    )
                    return await structured_llm.ainvoke(extraction_prompt)

            try:
                results = await asyncio.gather(
                    *[
                        extract_single_chunk(chunk["content"])
                        for chunk in tool_contents
                    ]
                )
                for chunk, result in zip(tool_contents, results):
                    for finding in getattr(result, "findings", []) or []:
                        dimensions = classify_text_dimensions(finding.fact)
                        structured_context.append(
                            {
                                "content": finding.fact,
                                "source": finding.source,
                                "type": "agent_fact",
                                "fact_type": dimensions[0] if dimensions else "general",
                                "node_id": chunk.get("node_id", ""),
                                "doc_id": chunk.get("doc_id")
                                or source_doc_map.get(finding.source, ""),
                            }
                        )
            except Exception as e:
                print(f"[RAG Agent] 结构化提取失败，降级保留原文片段: {e}")
                for chunk in tool_contents:
                    structured_context.append(
                        {
                            "content": str(chunk.get("content") or "")[:1200],
                            "source": "检索片段",
                            "type": "tool_excerpt",
                            "node_id": chunk.get("node_id", ""),
                            "doc_id": chunk.get("doc_id", ""),
                        }
                    )
        elif not read_chunk_attempted:
            last_msg = response_state["messages"][-1].content
            if last_msg:
                structured_context.append(
                    {"content": last_msg, "source": "检索总结"}
                )

        # ==== 3) 确定性 H_facts + Agent 精读事实合并 ====
        new_context = _dedupe_context(
            state.get("rag_context", []),
            deterministic_context + structured_context,
        )

        return {
            "rag_context": new_context,
            "rag_loop_count": state.get("rag_loop_count", 0) + 1,
            "visited_nodes": list(expanded_visited),
            "has_deep_read": has_deep_read,
            "has_key_facts": state.get("has_key_facts", False) or has_key_facts,
            "raw_dense_scores": raw_scores,
            "rag_trajectory": [retrieval_trace],
        }

    except Exception as e:
        print(f"[RAG Agent] 提取阶段崩溃了: {e}")
        error_item = {
            "content": f"检索过程异常，已保留系统确定性事实。错误：{str(e)[:200]}",
            "source": "系统错误",
        }
        new_context = _dedupe_context(
            state.get("rag_context", []),
            deterministic_context + [error_item],
        )
        return {
            "rag_context": new_context,
            "rag_loop_count": state.get("rag_loop_count", 0) + 1,
            "has_key_facts": state.get("has_key_facts", False) or has_key_facts,
            "raw_dense_scores": raw_scores,
            "rag_trajectory": [retrieval_trace],
        }
    finally:
        reset_request_parent_facts(parent_token)


# =====================================================================
# 确定性置信度门控（替代 LLM Grader）
# =====================================================================
async def grader_node(state: RagInternalState) -> dict:
    """
    专利 S3：
      P_conf = Mean(Scores) - lambda * Var(Scores)
      - high      : 直接放行，上下文交给外层 Synthesizer；
      - ambiguous : 计算 DeltaE，交给 graph_leap 做 BM25 补召回；
      - low       : 上下文不足以支撑回答，走 force_prompt 兜底。
    """
    cfg = settings.rag_fact_config

    visited = state.get("visited_nodes", [])
    has_key_facts = state.get("has_key_facts", False)
    has_deep_read = state.get("has_deep_read", False)

    # 物理锁：既没精读正文/PDF 内容，也没有系统保留的关键事实，打回让 Agent 精读
    task = state.get("task_id")
    if not visited and not has_key_facts and not has_deep_read:
        record("skip", state.get("query", ""), task=task, reason="未精读且没有保留事实，未通过证据检查")
        print("[Confidence Gate] 拦截！检测到特工试图用摘要蒙混过关！")
        return {
            "rag_judgement_passed": False,
            "rag_judgement_reason": (
                "【系统最高红牌警告】检测到你只看了预览摘要，未调用 `read_chunk` "
                "读取具体正文，且系统没有拿到折叠前关键事实。请立刻去精读正文！"
            ),
            "rag_missing_entity": "",
            "missing_entities": [],
            "confidence_score": 0.0,
            "confidence_band": "low",
            "rag_final_result": "",
        }

    query = state.get("query", "")
    # 口径明确：RAG 子图以 Planner 子任务为单位完成检索、事实评分、
    # 置信度和实体差集；最终 Synthesizer 再按 user_query 汇总。
    # 多子任务时各自补自己的缺失实体，不跨子任务混用 ΔE。
    entity_query = query
    max_context_chars = int(cfg.get("max_context_chars", 12000))
    rag_context, _ = apply_context_budget(
        state.get("active_context", state.get("rag_context", [])) if state.get("leap_count", 0) else state.get("rag_context", []),
        max_context_chars,
        formatter=format_context,
    )
    context_str = format_context(rag_context) if rag_context else ""
    final_context_chars = len(context_str)
    context_text = "\n".join(
        str(item.get("content") or "") for item in rag_context if isinstance(item, dict)
    )
    scores = list((state.get("raw_dense_scores") or {}).values())

    if not context_text.strip():
        record("gate", query, task=task, score=0.0, band="low", reason="上下文为空，转入降级回答")
        print("[Confidence Gate] LOW | 上下文为空，无法支撑回答。")
        return {
            "rag_judgement_passed": False,
            "rag_judgement_reason": "当前上下文为空，无法形成可核查结论。",
            "rag_missing_entity": "",
            "missing_entities": [],
            "confidence_score": 0.0,
            "confidence_band": "low",
            "rag_final_result": "",
        }

    confidence = compute_confidence(
        scores=scores,
        lambda_=float(cfg.get("lambda_conf", 1.0)),
        tau_low=float(cfg.get("tau_low", 0.55)),
        tau_high=float(cfg.get("tau_high", 0.75)),
    )

    band = confidence.band
    if current_trace.get() is not None:
        record("gate", query, task=task, score=confidence.score, band=band,
               mean=confidence.mean, variance=confidence.variance,
               penalty=float(cfg.get("lambda_conf", 1.0)),
               low=float(cfg.get("tau_low", 0.55)), high=float(cfg.get("tau_high", 0.75)),
               reason={"high": "置信度达标，无需补召回", "low": "置信度过低，转入降级回答"}.get(band, ""),
               removed=max(0, context_char_length(state.get("rag_context", [])) - context_char_length(rag_context)))

    def record_final():
        if current_trace.get() is None:
            return
        items = [{"type": item.get("type"), "text": format_context([item]),
                  "node": item.get("node_id"), "source": item.get("source")}
                 for item in rag_context if isinstance(item, dict) and item.get("content")]
        record("final", query, task=task, context=context_str, items=items)

    if band == "high":
        record_final()
        print(
            f"[Confidence Gate] HIGH | mean={confidence.mean:.3f} "
            f"var={confidence.variance:.4f} conf={confidence.score:.3f} "
            f"context={final_context_chars} chars → 放行"
        )
        return {
            "rag_judgement_passed": True,
            "rag_judgement_reason": (
                f"检索置信度 {confidence.score:.3f} 位于高置信区间 "
                f"(mean={confidence.mean:.3f}, var={confidence.variance:.4f})。"
            ),
            "rag_missing_entity": "",
            "missing_entities": [],
            "confidence_score": confidence.score,
            "confidence_band": band,
            "final_context_chars": final_context_chars,
            "rag_final_result": context_str,
            "active_context": rag_context,
            "rag_trajectory": [{"stage": "gate", "confidence": confidence.score, "band": band, "context": rag_context}],
        }

    if band == "low":
        print(
            f"[Confidence Gate] LOW | mean={confidence.mean:.3f} "
            f"var={confidence.variance:.4f} conf={confidence.score:.3f} → 降级"
        )
        return {
            "active_context": rag_context,
            "rag_trajectory": [{"stage": "gate", "confidence": confidence.score, "band": band, "context": rag_context}],
            "rag_judgement_passed": False,
            "rag_judgement_reason": (
                f"检索置信度 {confidence.score:.3f} 低于下限，当前上下文不足以形成可核查结论。"
            ),
            "rag_missing_entity": "",
            "missing_entities": [],
            "confidence_score": confidence.score,
            "confidence_band": band,
            "rag_final_result": "",
        }

    # ambiguous：计算 DeltaE
    missing_entities = find_missing_entities(
        query=entity_query,
        context_text=context_text,
        enable_dimension_check=bool(cfg.get("enable_dimension_gap_check", True)),
    )
    if current_trace.get() is not None:
        reason = ""
        if not missing_entities:
            reason = "实体差集为空，无需补召回"
        elif state.get("leap_count", 0) >= int(cfg.get("max_leap", 2)):
            reason = "已达到补召回轮数上限"
        elif state.get("supplement_added_count", 1) <= 0:
            reason = "上一轮未增加证据，停止补召回"
        record("missing", query, task=task, entities=missing_entities, reason=reason)
    first_missing = missing_entities[0] if missing_entities else ""

    # S34 补齐成功（或本来 ΔE 为空）：不再用 force_prompt 二次总结，
    # 直接把更新后的原文证据交给 S4/Synthesizer。
    if not missing_entities:
        record_final()
        print(
            f"[Confidence Gate] AMBIGUOUS but ΔE=empty → 直接交给 S4 "
            f"(conf={confidence.score:.3f}, context={final_context_chars} chars)"
        )
        return {
            "rag_judgement_passed": True,
            "rag_judgement_reason": (
                f"检索置信度 {confidence.score:.3f} 位于模糊区间，"
                "但实体差集为空，补充上下文已可直接用于最终生成。"
            ),
            "rag_missing_entity": "",
            "missing_entities": [],
            "confidence_score": confidence.score,
            "confidence_band": band,
            "final_context_chars": final_context_chars,
            "rag_final_result": context_str,
            "active_context": rag_context,
            "rag_trajectory": [{"stage": "gate", "confidence": confidence.score, "band": band, "missing_entities": [], "context": rag_context}],
        }

    print(
        f"[Confidence Gate] AMBIGUOUS | mean={confidence.mean:.3f} "
        f"var={confidence.variance:.4f} conf={confidence.score:.3f} "
        f"| DeltaE={missing_entities or '空'}"
    )

    return {
        "rag_judgement_passed": False,
        "rag_judgement_reason": (
            f"检索置信度 {confidence.score:.3f} 位于模糊区间 "
            f"[{cfg.get('tau_low')}, {cfg.get('tau_high')})；"
            f"缺失实体：{missing_entities or '无'}。"
        ),
        "rag_missing_entity": first_missing,
        "missing_entities": missing_entities,
        "active_context": rag_context,
        "rag_trajectory": [{"stage": "gate", "confidence": confidence.score, "band": band, "missing_entities": missing_entities, "context": rag_context}],
        "confidence_score": confidence.score,
        "confidence_band": band,
        "rag_final_result": "",
    }


# =====================================================================
# 确定性补召回节点（专利 S33/S34）
# =====================================================================
async def graph_leap_node(state: RagInternalState) -> dict:
    """
    用实体差集在全量非结构化库上做 BM25 补召回。

    与旧实现的区别：
      - 不再依赖 LLM 给出的单个 missing_entity；
      - 支持一次补多个缺失实体；
      - 去重、命中校验、独立预算、上下文长度上限；
      - 只返回“新增条目”，配合 operator.add 不会重复累积旧上下文。
    """
    cfg = settings.rag_fact_config
    entities = list(state.get("missing_entities") or [])
    if not entities and state.get("rag_missing_entity"):
        entities = [state["rag_missing_entity"]]
    entities = [str(e).strip() for e in entities if str(e).strip()]

    task = state.get("task_id")
    query = state.get("query", "")
    if not entities:
        record("skip", query, task=task, reason="实体差集为空，无需补召回")
        return {
            "supplement_added_count": 0,
            "rag_missing_entity": "",
            "rag_judgement_reason": "实体差集为空，无需补召回。",
        }

    print(f"\n[Supplement] 系统接管：按缺失实体 {entities} 执行确定性 BM25 补召回...")

    context_items = state.get("active_context", state.get("rag_context", []))
    max_chars = int(cfg.get("max_context_chars", 12000))

    existing_ids = {
        str(item.get("node_id"))
        for item in context_items
        if isinstance(item, dict) and item.get("node_id")
    }
    existing_ids.update(str(nid) for nid in state.get("supplemented_node_ids", []))
    existing_doc_ids = {
        str(item.get("doc_id"))
        for item in context_items
        if isinstance(item, dict) and item.get("doc_id")
    }

    failed = False
    try:
        results = await asyncio.to_thread(
            lambda: kb_handler.supplement_by_entities(
                entities=entities,
                existing_node_ids=list(existing_ids),
                existing_doc_ids=list(existing_doc_ids),
                top_k_per_entity=int(cfg.get("top_k_per_entity", 1)),
                max_total=int(cfg.get("max_supplement_facts", 6)),
            )
        )
    except Exception as e:
        failed = True
        print(f"[Supplement] 补召回异常: {e}")
        results = []

    new_entries: List[dict] = []
    existing_contents = {
        _normalize_content(item.get("content"))
        for item in context_items
        if isinstance(item, dict)
    }
    for item in results:
        content = str(item.get("content") or "").strip()
        if not content:
            continue
        content_key = _normalize_content(content)
        if content_key in existing_contents:
            continue
        existing_contents.add(content_key)
        new_entries.append(
            {
                # content 只放原文证据；缺失实体标签放独立字段，
                # 不能污染 S32 的实体覆盖率判断。
                "content": content,
                "source": item.get("source") or "未知文献",
                "type": "supplement",
                "entity": item.get("entity"),
                "node_id": item.get("node_id"),
                "doc_id": item.get("doc_id"),
                "cross_doc": item.get("cross_doc", False),
            }
        )

    # 与门控共用完整格式化预算，补充线索可替换低优先级摘要。
    selected, _ = apply_context_budget(context_items + new_entries, max_chars, formatter=format_context)
    accepted = [entry for entry in new_entries if any(entry is item for item in selected)]

    if current_trace.get() is not None:
        scores = {(r.get("node_id"), r.get("entity")): r.get("score") for r in results}
        reason = ""
        if not accepted:
            reason = ("BM25 检索异常" if failed else "没有匹配的新证据" if not results
                      else "候选已存在或为空" if not new_entries else "剩余预算不足")
        record("supplement", query, task=task, round=state.get("leap_count", 0) + 1,
               reason=reason, entities=entities, items=[
                   dict(r, score=scores.get((r.get("node_id"), r.get("entity"))))
                   for r in accepted
               ])
    added_count = len(accepted)
    node_ids = [str(entry.get("node_id")) for entry in accepted if entry.get("node_id")]

    if added_count:
        print(f"[Supplement] 补召回成功：新增 {added_count} 条原文证据。")
    else:
        print("[Supplement] 未找到新的有效证据，本轮补召回停止。")

    return {
        # 只返回新增条目；rag_context 使用 operator.add，不能返回整条旧上下文
        "rag_context": accepted,
        "active_context": selected,
        "rag_trajectory": [{"stage": "supplement", "entities": entities, "candidates": results, "accepted": accepted, "context": selected}],
        "leap_count": state.get("leap_count", 0) + 1,
        "supplement_added_count": added_count,
        "supplemented_node_ids": node_ids,
        "rag_missing_entity": "",
        "rag_judgement_reason": (
            f"系统已按缺失实体 {entities} 补召回 {added_count} 条原文证据。"
            if added_count
            else f"缺失实体 {entities} 未找到新的有效原文证据，停止补召回。"
        ),
    }


# =====================================================================
# 优雅降级节点
# =====================================================================
async def force_prompt_node(state: RagInternalState) -> dict:
    print("\n[Force Prompt] 检索置信度不足，触发优雅降级，进行局部总结...")

    query = state.get("query", "")
    user_query = state.get("user_query") or query
    max_chars = int(settings.rag_fact_config.get("max_context_chars", 12000))
    rag_context_list, _ = apply_context_budget(
        state.get("active_context", state.get("rag_context", [])),
        max(1, max_chars - len("【本地碎片积累】\n")) if max_chars > 0 else max_chars,
        formatter=format_context,
    )
    context_str = format_context(rag_context_list)

    if not context_str.strip():
        context_str = "无任何有效检索信息。"

    web_res = ""
    if state.get("enable_web_search", False):
        print("[Force Prompt] 联网搜索已开启，正在去全网捞取补丁...")
        try:
            search_query = f"{query} {state.get('rag_judgement_reason', '')}"
            web_res = web_search.invoke({"query": search_query})
            web_res = f"\n\n【全网实时补充内容】\n{web_res}"
        except Exception as e:
            print(f"[Force Prompt] 联网补丁失败 (可能是没配置 Key): {e}")
    else:
        print("[Force Prompt] 联网功能已关闭，仅基于本地知识强行交卷。")

    combined_context = f"【本地碎片积累】\n{context_str}"
    if max_chars <= 0 or len(combined_context) + len(web_res) <= max_chars:
        combined_context += web_res
    record("fallback", query, task=state.get("task_id"), context=combined_context)
    final_context_chars = len(combined_context)
    print(f"[Force Prompt] final context={final_context_chars} chars")

    force_prompt_text = get_prompt("rag_force")
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", force_prompt_text),
            (
                "human",
                f"【用户原始问题】\n{user_query}\n\n"
                f"【当前子任务】\n{query}\n\n"
                f"【目前收集到的资料库】\n{combined_context}",
            ),
        ]
    )

    llm = get_rag_llm()

    try:
        response = await llm.ainvoke(prompt.format_messages())
        return {
            "rag_final_result": response.content,
            "final_context_chars": final_context_chars,
            "active_context": rag_context_list,
            "rag_trajectory": [{"stage": "force_prompt", "context": rag_context_list, "input": combined_context}],
        }
    except Exception as e:
        print(f"[Force Prompt] 总结失败: {e}")
        return {
            "rag_final_result": (
                f"由于检索多次未果且总结出错，仅能提供原始碎片：{context_str[:400]}..."
            ),
            "final_context_chars": final_context_chars,
            "active_context": rag_context_list,
            "rag_trajectory": [{"stage": "force_prompt", "context": rag_context_list, "input": combined_context}],
        }
