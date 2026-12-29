"""
主知识库检索中心。

在原有 Vector + BM25 + RRF + Rerank + 父节点折叠的基础上，按专利 S2/S3 增加：

  1. 双视角掩码在向量化前生效（views.apply_view_masks）；
  2. BM25 只索引叶子节点，保证命中集是叶子集；
  3. 显式 RRF：1/(k0+R_dense) + 1/(k0+R_sparse)；
  4. 保留原始稠密余弦分数，供 S3 置信度公式使用；
  5. 折叠前按查询抽取 Top-K 关键事实，结构化绑定到父节点 H_facts；
  6. 基于缺失实体的 BM25 确定性补召回。

注意：所有父节点折叠都返回父节点副本，避免把某个 query 的 H_facts
写回全局 docstore，污染后续查询。
"""
from __future__ import annotations

import copy
import json
import math
from collections import defaultdict
from contextvars import ContextVar
from typing import Any, Dict, List, Optional, Sequence, Tuple

import chromadb
from llama_index.core import (
    Settings,
    StorageContext,
    VectorStoreIndex,
    load_index_from_storage,
)
from llama_index.core.node_parser import get_leaf_nodes
from llama_index.core.schema import (
    MetadataMode,
    NodeRelationship,
    NodeWithScore,
    TextNode,
)
from llama_index.embeddings.openai import OpenAIEmbedding
from llama_index.llms.openai_like import OpenAILike
from llama_index.postprocessor.dashscope_rerank import DashScopeRerank
from llama_index.retrievers.bm25 import BM25Retriever
from llama_index.vector_stores.chroma import ChromaVectorStore

from configs.settings import settings
from server.knowledge_base.bm25 import BM25Index
from server.knowledge_base.fact_extractor import FactScoringError, select_top_k_facts
from server.knowledge_base.fact_schema import (
    dimensions_to_str,
    format_facts,
    merge_dimensions,
    serialize_facts,
)
from server.knowledge_base.views import EMBED_EXCLUDED_KEYS, LLM_EXCLUDED_KEYS, apply_view_masks


# =====================================================================
# 请求级父节点事实快照
# =====================================================================
# 父节点的 H_facts 是“本次查询”的折叠结果，不能按 parent_id 放进全局
# 字典，否则并发请求命中同一父节点时会串用后一次查询的事实。
# rag_retrieve_node 在调用 ReAct Agent 前设置本 query 的父节点副本，
# read_chunk 在同一异步上下文里读取；请求结束即 reset。
_request_parent_facts: ContextVar[Dict[str, Any]] = ContextVar(
    "request_parent_facts",
    default={},
)


def set_request_parent_facts(copies: Dict[str, Any]):
    return _request_parent_facts.set(dict(copies or {}))


def reset_request_parent_facts(token) -> None:
    _request_parent_facts.reset(token)


def get_request_parent_copy(parent_id: str):
    return _request_parent_facts.get({}).get(str(parent_id))


class EmeiKnowledgeBase:
    def __init__(self):
        self.index = None
        self.node_store = None
        self.bm25_retriever = None
        self._retrieval_cache: Dict[Tuple, List[NodeWithScore]] = {}
        self._retrieval_cache_limit = 32
        self._bm25_index: Optional[BM25Index] = None
        self._bm25_nodes: Dict[str, Any] = {}
        self._main_bm25_index: Optional[BM25Index] = None
        self._main_leaf_nodes: Dict[str, Any] = {}

        llm_conf = settings.llm
        Settings.llm = OpenAILike(
            api_key=llm_conf["api_key"],
            api_base=llm_conf["base_url"],
            model=llm_conf["model_id"],
            is_chat_model=True,
            context_window=llm_conf.get("context_window", 128000),
            timeout=60.0,
        )

        embed_conf = settings.embed
        Settings.embed_model = OpenAIEmbedding(
            api_key=settings.aliyun_API_KEY,
            api_base=embed_conf["base_url"],
            model_name=embed_conf["model_id"],
            embed_batch_size=embed_conf.get("batch_size", 10),
        )

    # =====================================================================
    # 初始化
    # =====================================================================
    def _load_pdf_supplement_nodes(self) -> List[Any]:
        """
        把 PDF 专用 docstore 的 chunk 转成轻量 TextNode，加入补召回索引。

        专利 S33 要求“全量非结构化数据库”，主知识库之外还有 PDF 独立索引；
        这里只把 PDF 原文并入 BM25 补召回，不改变主 RAG 的 RRF 检索候选。
        """
        try:
            from server.pdf_rag.layer3_chunking.indexer import (
                load_all_doc_ids,
                load_doc_chunks,
            )

            pdf_nodes: List[Any] = []
            for doc_id in load_all_doc_ids():
                for chunk in load_doc_chunks(doc_id):
                    text = str(chunk.get("text") or "")
                    if not text.strip():
                        continue
                    metadata = dict(chunk.get("metadata") or {})
                    metadata["source_type"] = "pdf"
                    metadata["document_title"] = (
                        metadata.get("document_title")
                        or metadata.get("file_name")
                        or metadata.get("doc_id")
                        or doc_id
                        or "PDF 文档"
                    )

                    chunk_id = str(chunk.get("chunk_id") or "")
                    if not chunk_id:
                        continue
                    node = TextNode(text=text, id_=f"pdf:{chunk_id}")
                    node.metadata = metadata
                    pdf_nodes.append(node)

            if pdf_nodes:
                print(f"补召回索引已并入 {len(pdf_nodes)} 个 PDF 原文 chunk。")
            return pdf_nodes
        except Exception as e:
            print(f"[Handler] 加载 PDF 补召回节点失败（不影响主知识库）: {e}")
            return []

    def initialize(self):
        """从磁盘 ChromaDB + docstore 加载索引，并构建叶子级 BM25。"""
        chroma_conf = settings.chroma_config
        client = chromadb.PersistentClient(path=chroma_conf["absolute_path"])
        chroma_collection = client.get_or_create_collection(chroma_conf["collection_name"])
        vector_store = ChromaVectorStore(chroma_collection=chroma_collection)

        docstore_dir = str(settings.BASE_DIR / "storage" / "docstore")
        self.storage_context = StorageContext.from_defaults(
            vector_store=vector_store,
            persist_dir=docstore_dir,
        )

        self.index = load_index_from_storage(
            self.storage_context,
            embed_model=Settings.embed_model,
        )

        all_nodes = list(self.storage_context.docstore.docs.values())

        # 双视角掩码对已持久化节点再兜底一次；如果节点在入库时已设置，
        # 这里是幂等 union，不会破坏已有排除字段。
        apply_view_masks(all_nodes)

        # 专利要求“命中叶子结点集”：BM25 不能把父节点当作候选。
        leaf_nodes = get_leaf_nodes(all_nodes)
        if leaf_nodes:
            self.bm25_retriever = BM25Retriever.from_defaults(
                nodes=leaf_nodes,
                similarity_top_k=20,
            )
        else:
            self.bm25_retriever = None

        cfg = settings.rag_fact_config
        k1 = float(cfg.get("bm25_k1", 1.5))
        b = float(cfg.get("bm25_b", 0.75))

        # 主知识库稀疏路：用同一套可配置 BM25 参与 RRF 排序，
        # 只包含主知识库叶子，避免 PDF chunk 进入主图的 read_chunk 链路。
        self._main_leaf_nodes = {node.node_id: node for node in leaf_nodes}
        self._main_bm25_index = BM25Index(k1=k1, b=b)
        try:
            self._main_bm25_index.fit(
                [
                    (node.node_id, node.get_content(metadata_mode=MetadataMode.NONE))
                    for node in leaf_nodes
                ]
            )
        except Exception as e:
            print(f"[Handler] 构建主知识库 BM25 失败，退回 bm25s: {e}")
            self._main_bm25_index = None

        # 专利 S33 的可配置 BM25（k1 / b）用于缺失实体补召回。
        # 补召回索引额外并入 PDF 原文 chunk，对应“全量非结构化数据库”。
        pdf_nodes = self._load_pdf_supplement_nodes()
        supplement_nodes = list(leaf_nodes) + pdf_nodes
        self._bm25_nodes = {node.node_id: node for node in supplement_nodes}
        self._bm25_index = BM25Index(k1=k1, b=b)
        try:
            self._bm25_index.fit(
                [
                    (node.node_id, node.get_content(metadata_mode=MetadataMode.NONE))
                    for node in supplement_nodes
                ]
            )
        except Exception as e:
            print(f"[Handler] 构建 BM25 补召回索引失败，退回 bm25s: {e}")
            self._bm25_index = None
        self._retrieval_cache.clear()

        print(
            f"知识库加载成功！双路检索引擎初始化完毕 "
            f"(叶子节点 {len(leaf_nodes)} / 全部节点 {len(all_nodes)})。"
        )

    # =====================================================================
    # 检索主入口
    # =====================================================================
    def retrieve_with_rerank(
        self,
        query_str: str,
        top_k: int = 20,
        rerank_top_n: int = 10,
        query_type: str = "mixed",
        use_cache: bool = True,
        trace_groups: Optional[dict] = None,
    ) -> List[NodeWithScore]:
        """
        参数 query_type:
          - "micro":      只要最精细的叶子，不合并
          - "macro":      只要折叠后的宏观父节点（摘要 + H_facts）
          - "mixed":      既保留折叠父节点，也保留底层叶子
          - "compressed": macro 的别名，用于验证压缩效果
        """
        if not self.index:
            self.initialize()

        if query_type in ("compressed", "folded"):
            query_type = "macro"

        query_str = (query_str or "").strip()
        if not query_str:
            return []

        cfg = settings.rag_fact_config
        cache_key = (query_str, int(top_k), int(rerank_top_n), query_type,
                     json.dumps(cfg, sort_keys=True, ensure_ascii=False, default=str))
        if trace_groups is None and use_cache and cache_key in self._retrieval_cache:
            return list(self._retrieval_cache[cache_key])

        # ==== 1) 稠密检索：只保留叶子，并保存原始余弦分数 ====
        vector_retriever = self.index.as_retriever(similarity_top_k=top_k)
        dense_nodes = [
            n for n in vector_retriever.retrieve(query_str) if self._is_leaf(n.node)
        ]

        # ==== 2) 稀疏检索：BM25 已只含叶子 ====
        sparse_nodes: List[NodeWithScore] = []
        if self._main_bm25_index is not None:
            for node_id, score in self._main_bm25_index.search(
                query_str, top_k=top_k
            ):
                node = self._main_leaf_nodes.get(str(node_id))
                if node is not None:
                    sparse_nodes.append(
                        NodeWithScore(node=node, score=float(score))
                    )

        # 自定义 BM25 无命中时退回 bm25s，保证兼容性
        if not sparse_nodes and self.bm25_retriever is not None:
            sparse_nodes = [
                n for n in self.bm25_retriever.retrieve(query_str)
                if self._is_leaf(n.node)
            ]

        # ==== 3) 显式 RRF（专利 S_RRF 公式）====
        fused_nodes = self._rrf_fuse(
            dense_nodes=dense_nodes,
            sparse_nodes=sparse_nodes,
            k0=float(cfg.get("rrf_k0", 60)),
        )
        if trace_groups is not None:
            # 重排器可能就地修改 score，先保存原始融合分数。
            dense = {n.node_id: i for i, n in enumerate(dense_nodes, 1)}
            sparse = {n.node_id: i for i, n in enumerate(sparse_nodes, 1)}
            rrf = {n.node_id: float(n.score) for n in fused_nodes}
        # S23：两路各取 top_k，融合后仍必须截断到统一的命中集，
        # 否则两路不重叠时会得到 2*top_k 个候选，S24/S31 口径不一致。
        fused_nodes = fused_nodes[: max(1, int(top_k))]
        rank_trace = {
            n.node_id: {"rrf_score": n.score, "rrf_rank": i + 1}
            for i, n in enumerate(fused_nodes)
        }
        for name, nodes in (("dense_rank", dense_nodes), ("sparse_rank", sparse_nodes)):
            for i, node in enumerate(nodes):
                if node.node_id in rank_trace:
                    rank_trace[node.node_id][name] = i + 1
        if not fused_nodes:
            return []

        # ==== 4) 重排：默认只改顺序，不改变专利 S23 的 RRF 命中集 ====
        preserve_membership = bool(cfg.get("rerank_preserve_membership", True))
        if not bool(settings.knowledge_config.get("knowledge.rerank_enabled", True)):
            reranked_nodes = list(fused_nodes)
        else:
            try:
                preserve_membership = bool(
                    cfg.get("rerank_preserve_membership", True)
                )
                reranker = DashScopeRerank(
                    model=settings.reranker_llm["model_id"],
                    api_key=settings.reranker_llm["api_key"],
                    top_n=len(fused_nodes) if preserve_membership else rerank_top_n,
                )
                reranked_nodes = reranker.postprocess_nodes(
                    fused_nodes,
                    query_str=query_str,
                )
            except Exception as e:
                print(f"[Handler] 重排失败，保留 RRF 结果: {e}")
                reranked_nodes = list(fused_nodes)

        if not reranked_nodes:
            # 重排器异常返回空时，保留 RRF 命中集，不能丢候选
            reranked_nodes = list(fused_nodes)

        # 即便重排器返回的条数少于 RRF 命中集，也补齐成员，
        # 保证 S23→S24→S31 使用的是同一份叶子集。
        if preserve_membership:
            reranked_ids = {n.node_id for n in reranked_nodes}
            reranked_nodes.extend(
                n for n in fused_nodes if n.node_id not in reranked_ids
            )

        # 查询期分数（_raw_dense_score）不能写回共享 docstore 节点：
        # 否则两个请求命中同一未折叠叶子时后写覆盖前写，缓存也会串分。
        # 为本次检索复制一份叶子 NodeWithScore，分数只存在于本次结果里。
        isolated_nodes: List[NodeWithScore] = []
        seen_node_ids: set[str] = set()
        for node_with_score in reranked_nodes:
            node_id = node_with_score.node_id
            if node_id in seen_node_ids:
                continue
            seen_node_ids.add(node_id)
            node_copy = copy.deepcopy(node_with_score.node)
            node_copy.metadata.pop("_raw_dense_score", None)
            node_copy.metadata["_retrieval_trace"] = json.dumps(rank_trace.get(node_id, {}))
            isolated_nodes.append(
                NodeWithScore(node=node_copy, score=node_with_score.score)
            )
        reranked_nodes = isolated_nodes

        # 专利 S31：P_conf 的输入必须是“同一命中叶子集、同一 query、
        # 同一余弦口径”。这里统一对 RRF 命中叶子重算 V_embed 余弦，
        # 不再混用 Chroma 适配器分数、稀疏 0 分或 PDF 的另一套相似度。
        leaf_cosines = self._compute_leaf_cosines(query_str, reranked_nodes)
        for node_with_score in reranked_nodes:
            cosine = leaf_cosines.get(node_with_score.node_id)
            if cosine is not None:
                node_with_score.node.metadata["_raw_dense_score"] = cosine

        if trace_groups is not None:
            for hit in reranked_nodes:
                node = hit.node
                meta = node.metadata
                parent = node.parent_node
                pid = parent.node_id if parent else ""
                group = trace_groups.setdefault(pid, {
                    "parent": pid, "leaves": [], "candidates": [],
                    "reason": "精细检索模式" if query_type == "micro" else
                              ("未找到父节点" if pid else "无父节点"),
                })
                group["leaves"].append({
                    "id": hit.node_id, "dense": dense.get(hit.node_id),
                    "sparse": sparse.get(hit.node_id), "rrf": rrf.get(hit.node_id),
                    "cosine": leaf_cosines.get(hit.node_id),
                    "title": meta.get("title") or meta.get("document_title") or "未命名片段",
                    "source": meta.get("file_name") or meta.get("document_title") or "未知来源",
                    "text": node.get_content(metadata_mode=MetadataMode.NONE),
                    "embed": [k for k in meta if k not in EMBED_EXCLUDED_KEYS and k != "_raw_dense_score"],
                    "llm": [k for k in meta if k not in LLM_EXCLUDED_KEYS and k != "_raw_dense_score"],
                })

        if query_type == "micro":
            if trace_groups is None:
                self._cache_put(cache_key, reranked_nodes)
            return list(reranked_nodes)

        # ==== 5) 父节点折叠 + 折叠前关键事实绑定 ====
        parent_counts: Dict[str, int] = defaultdict(int)
        parent_map: Dict[str, List[NodeWithScore]] = defaultdict(list)

        for node_with_score in reranked_nodes:
            parent_rel = node_with_score.node.parent_node
            if parent_rel:
                parent_id = parent_rel.node_id
                parent_counts[parent_id] += 1
                parent_map[parent_id].append(node_with_score)

        final_nodes: List[NodeWithScore] = []
        merged_parent_ids: set[str] = set()

        for parent_id, hit_count in parent_counts.items():
            stored_parent = self.storage_context.docstore.get_node(parent_id)
            if stored_parent is None:
                continue

            total_children = len(
                stored_parent.relationships.get(NodeRelationship.CHILD, [])
            ) or hit_count
            threshold = self._merge_threshold(
                total_children=total_children,
                cfg=cfg,
            )
            group = trace_groups[parent_id] if trace_groups is not None else None
            if group is not None:
                group.update(threshold=threshold, reason="未达折叠阈值" if hit_count < threshold else "未提取到有效事实")
            if hit_count < threshold:
                continue

            # 关键：返回父节点副本，避免把当前 query 的 H_facts 写回全局 docstore
            parent_copy = copy.deepcopy(stored_parent)
            hit_nodes = [n.node for n in parent_map[parent_id]]

            try:
                if bool(cfg.get("include_h_facts", True)):
                    facts = select_top_k_facts(
                        query=query_str,
                        nodes=hit_nodes,
                        candidates=group["candidates"] if group is not None else None,
                        top_k=int(cfg.get("top_k_facts", 5)),
                        alpha=float(cfg.get("alpha", 0.65)),
                        beta=float(cfg.get("beta", 0.35)),
                        density_scale=float(cfg.get("entity_density_scale", 1.0)),
                        embed_model=(
                            Settings.embed_model
                            if cfg.get("use_embedding_similarity", True)
                            else None
                        ),
                        # 折叠会替换整组命中叶子，因此所有将被移除的叶子
                        # 都必须参与事实候选；不能再被 max_fact_nodes 截断。
                        max_sentences_per_node=0,
                        max_nodes=len(hit_nodes),
                        max_node_chars=0,
                        # 严格模式下余弦失败不放行字符相似度降级，
                        # 由空 H_facts 保护逻辑保留叶子。
                        strict_scoring=bool(cfg.get("fact_scoring_strict", True)),
                    )
                else:
                    # include_h_facts=false 是消融实验：只保留父摘要
                    facts = []
            except FactScoringError as e:
                if group is not None:
                    group["reason"] = "事实评分失败"
                print(f"[Fold] 句向量评分失败，保留叶子不折叠: {e}")
                for hit in parent_map[parent_id]:
                    hit.node.metadata["_fact_extraction_error"] = str(e)
                facts = []
            except Exception as e:
                if group is not None:
                    group["reason"] = "事实抽取异常"
                print(f"[Fold] 事实抽取异常，保留叶子不折叠: {e}")
                for hit in parent_map[parent_id]:
                    hit.node.metadata["_fact_extraction_error"] = str(e)
                facts = []

            # 专利 S25 的前置条件：折叠替换前必须已经绑定事实。
            # 如果 Top-K 事实为空，继续折叠会丢失整组叶子原文，
            # 此时保留叶子（不把 parent 加入 merged_parent_ids）。
            if (
                bool(cfg.get("include_h_facts", True))
                and not facts
                and bool(cfg.get("fold_replacement", True))
            ):
                print(
                    f"[Fold] 父节点 {parent_id} 未抽取到 H_facts，"
                    "保留命中叶子，跳过折叠替换。"
                )
                continue

            if facts:
                print(
                    f"[Fold] 父节点 {parent_id} 绑定 {len(facts)} 条事实 | "
                    f"scoring={facts[0].scoring_method} | "
                    f"ner={facts[0].ner_backend}"
                )

            summary = parent_copy.metadata.get("section_summary") or ""
            if not summary:
                summary = parent_copy.get_content(metadata_mode=MetadataMode.NONE)[:300]
                parent_copy.metadata["section_summary"] = summary

            parent_copy.metadata["key_facts"] = serialize_facts(facts)
            parent_copy.metadata["_child_retrieval_trace"] = json.dumps({n.node_id: json.loads(n.node.metadata.get("_retrieval_trace", "{}")) for n in parent_map[parent_id]})
            parent_copy.metadata["bubbled_snippets"] = format_facts(facts)
            parent_copy.metadata["parent_id"] = ""
            parent_copy.metadata["fact_tags"] = dimensions_to_str(
                merge_dimensions(
                    parent_copy.metadata.get("fact_tags"),
                    [fact.fact_type for fact in facts],
                )
            )

            child_raw_scores = {
                n.node_id: leaf_cosines[n.node_id]
                for n in parent_map[parent_id]
                if n.node_id in leaf_cosines
            }
            parent_copy.metadata.pop("_raw_dense_score", None)
            parent_copy.metadata.pop("_child_raw_scores", None)
            parent_copy.metadata["_child_raw_scores"] = json.dumps(
                child_raw_scores, ensure_ascii=False
            )
            if child_raw_scores:
                parent_copy.metadata["_raw_dense_score"] = max(
                    child_raw_scores.values()
                )
            apply_view_masks([parent_copy])

            # 父节点人为高分，保证在折叠结果中排在叶子前面
            final_nodes.append(NodeWithScore(node=parent_copy, score=10.0))
            merged_parent_ids.add(parent_id)
            if group is not None:
                keep = query_type == "mixed" and not bool(cfg.get("fold_replacement", True))
                group.update(summary=summary, folded=True, keep=keep,
                             reason="已添加父摘要，同时保留叶子" if keep else "已折叠")

        # ==== 6) 根据 query_type 决定叶子去留 ====
        for node_with_score in reranked_nodes:
            parent_rel = node_with_score.node.parent_node
            parent_id = parent_rel.node_id if parent_rel else None

            if parent_id in merged_parent_ids:
                # 专利 S24：折叠动作默认用“父摘要 + H_facts”替换命中的叶子。
                # mixed 仅在显式关闭 fold_replacement 时保留叶子，供消融对比。
                if query_type == "mixed" and not bool(
                    cfg.get("fold_replacement", True)
                ):
                    final_nodes.append(node_with_score)
                # macro/compressed 以及默认 mixed：丢弃已折叠叶子
            else:
                final_nodes.append(node_with_score)

        final_nodes.sort(key=lambda x: x.score or 0.0, reverse=True)
        if trace_groups is None:
            self._cache_put(cache_key, final_nodes)
        return list(final_nodes)

    # =====================================================================
    # 确定性补召回（专利 S33/S34）
    # =====================================================================
    def supplement_by_entities(
        self,
        entities: Sequence[str],
        existing_node_ids: Optional[Sequence[str]] = None,
        existing_doc_ids: Optional[Sequence[str]] = None,
        top_k_per_entity: int = 1,
        max_total: int = 6,
    ) -> List[Dict[str, Any]]:
        """
        用缺失实体在全量非结构化库上做 BM25 精确补召回。

        返回：[{content, source, node_id, entity, score}, ...]
        """
        if not self.index:
            self.initialize()
        if self._bm25_index is None and self.bm25_retriever is None:
            return []

        seen = set(existing_node_ids or [])
        results: List[Dict[str, Any]] = []

        # 专利 S34 要求“跨文档文本段落”：文档 ID 同时来自证据组装
        # （父摘要/事实/补充线索）和叶子索引反查，避免父摘要/Agent 事实
        # 没有节点 ID 时漏掉已有文档。
        known_doc_ids = {str(doc_id) for doc_id in (existing_doc_ids or []) if doc_id}
        known_doc_ids.update(
            self._node_doc_id(self._bm25_nodes[str(node_id)])
            for node_id in seen
            if str(node_id) in self._bm25_nodes
        )
        known_doc_ids.discard("")

        cross_only = bool(
            settings.rag_fact_config.get("supplement_cross_doc_only", False)
        )

        for raw_entity in entities:
            entity = str(raw_entity or "").strip()
            if not entity:
                continue

            hits: List[Tuple[Any, str, float, str, bool]] = []

            if self._bm25_index is not None:
                # 专利 S33/S34：显式按 k1/b 给全量库打分。
                # 必须先看全库，再按“包含完整实体”过滤，否则最高分有效
                # 段落可能落在候选窗外。
                scored = self._bm25_index.search(
                    entity,
                    top_k=max(len(self._bm25_nodes), 1),
                )
                for node_id, score in scored:
                    node = self._bm25_nodes.get(str(node_id))
                    if node is None or node.node_id in seen:
                        continue
                    if not self._is_leaf(node):
                        continue
                    content = node.get_content(metadata_mode=MetadataMode.NONE)
                    # 命中校验：BM25 可能因分词命中，但原文未必真的包含该实体
                    if entity.lower() not in content.lower():
                        continue
                    doc_id = self._node_doc_id(node)
                    cross_doc = bool(doc_id) and doc_id not in known_doc_ids
                    hits.append((node, content, float(score), doc_id, cross_doc))
            else:
                # 兜底：自定义索引不可用时退回 bm25s 检索器
                try:
                    nodes = self.bm25_retriever.retrieve(entity)
                except Exception as e:
                    print(f"[Supplement] BM25 补召回失败 ({entity}): {e}")
                    continue
                for node_with_score in nodes:
                    node = node_with_score.node
                    if not self._is_leaf(node) or node.node_id in seen:
                        continue
                    content = node.get_content(metadata_mode=MetadataMode.NONE)
                    if entity.lower() not in content.lower():
                        continue
                    doc_id = self._node_doc_id(node)
                    cross_doc = bool(doc_id) and doc_id not in known_doc_ids
                    hits.append(
                        (
                            node,
                            content,
                            float(node_with_score.score or 0.0),
                            doc_id,
                            cross_doc,
                        )
                    )

            if cross_only:
                hits = [item for item in hits if item[4]]

            # 跨文档优先，同文档内再按 BM25 分数降序
            hits.sort(key=lambda item: (item[4], item[2]), reverse=True)

            for node, content, score, doc_id, cross_doc in hits[:top_k_per_entity]:
                results.append(
                    {
                        "content": content,
                        "source": self._source_title(node),
                        "node_id": node.node_id,
                        "entity": entity,
                        "score": score,
                        "doc_id": doc_id,
                        "cross_doc": cross_doc,
                    }
                )
                seen.add(node.node_id)
                if len(results) >= max_total:
                    return results

        return results

    # =====================================================================
    # 精确读取 / 上下文扩展
    # =====================================================================
    def get_node_content_by_id(self, node_id: str) -> str:
        """根据 Agent 提供的 node_id，直接提取全量原文。"""
        if not self.index:
            self.initialize()

        try:
            node = self.index.docstore.get_node(node_id)
            return node.get_content(metadata_mode=MetadataMode.NONE)
        except Exception:
            return f"错误：未能在仓库中找到 ID 为 {node_id} 的文档片段。"

    def navigate_context(self, node_id: str, direction: str = "next") -> str:
        """利用 Node Relationship 寻找前后片段。"""
        if not self.index:
            self.initialize()

        try:
            node = self.index.docstore.get_node(node_id)

            target_id = None
            if direction == "next" and node.next_node:
                target_id = node.next_node.node_id
            elif direction == "prev" and node.prev_node:
                target_id = node.prev_node.node_id

            if target_id:
                return self.index.docstore.get_node(target_id).get_content(
                    metadata_mode=MetadataMode.NONE
                )
            return (
                f"已经到达文档的{'末尾' if direction == 'next' else '开头'}，"
                "无法继续扩展。"
            )
        except Exception:
            return "扩展上下文失败。"

    # =====================================================================
    # 内部工具
    # =====================================================================
    @staticmethod
    def _is_leaf(node) -> bool:
        return not node.relationships.get(NodeRelationship.CHILD)

    @staticmethod
    def _node_doc_id(node) -> str:
        metadata = node.metadata or {}
        return str(
            metadata.get("doc_id")
            or metadata.get("db_id")
            or metadata.get("file_path")
            or metadata.get("file_name")
            or ""
        )

    @staticmethod
    def _source_title(node) -> str:
        metadata = node.metadata or {}
        title = str(
            metadata.get("document_title")
            or metadata.get("file_name")
            or metadata.get("title")
            or "未知文献"
        )

        # PDF chunk：把页码/章节并入来源，保证补召回上下文可溯源
        if metadata.get("source_type") == "pdf":
            page = metadata.get("page_num")
            section = metadata.get("section_str")
            if not section:
                section_path = metadata.get("section_path") or []
                if isinstance(section_path, str):
                    section = section_path
                elif isinstance(section_path, (list, tuple)):
                    section = " > ".join(str(item) for item in section_path)
            suffix = f" 第{page}页" if page else ""
            if section:
                suffix += f" | {section}"
            return f"{title}{suffix}"

        return title

    @staticmethod
    def _cosine(vec_a: Sequence[float], vec_b: Sequence[float]) -> Optional[float]:
        """原始余弦，允许负值；无效向量返回 None，不能伪装成 0。"""
        if not vec_a or not vec_b or len(vec_a) != len(vec_b):
            return None
        dot = sum(float(a) * float(b) for a, b in zip(vec_a, vec_b))
        norm_a = math.sqrt(sum(float(a) * float(a) for a in vec_a))
        norm_b = math.sqrt(sum(float(b) * float(b) for b in vec_b))
        if norm_a <= 0 or norm_b <= 0:
            return None
        return dot / (norm_a * norm_b)

    def _compute_leaf_cosines(
        self,
        query_str: str,
        nodes: Sequence[NodeWithScore],
    ) -> Dict[str, float]:
        """
        S31 统一口径：同一 query、同一 V_embed、同一余弦函数。
        任何节点算不出分数就不写入，绝不写 0.0 冒充余弦。
        """
        if not nodes or Settings.embed_model is None:
            return {}

        node_ids: List[str] = []
        texts: List[str] = []
        for node_with_score in nodes:
            node = getattr(node_with_score, "node", node_with_score)
            if not self._is_leaf(node):
                continue
            text = node.get_content(metadata_mode=MetadataMode.EMBED)
            if not text.strip():
                continue
            node_ids.append(node.node_id)
            texts.append(text)

        if not texts:
            return {}

        try:
            query_vec = Settings.embed_model.get_text_embedding(query_str)
            try:
                vectors = Settings.embed_model.get_text_embedding_batch(
                    texts, show_progress=False
                )
            except TypeError:
                vectors = Settings.embed_model.get_text_embedding_batch(texts)
        except Exception as e:
            print(f"[Handler] 计算命中叶子余弦失败: {e}")
            return {}

        if not query_vec or len(vectors) != len(texts):
            print("[Handler] 命中叶子余弦数量不匹配，放弃本轮置信度分数")
            return {}

        result: Dict[str, float] = {}
        for node_id, vector in zip(node_ids, vectors):
            if not vector:
                continue
            cosine = self._cosine(query_vec, vector)
            if cosine is not None:
                result[node_id] = cosine
        return result

    @staticmethod
    def _rrf_fuse(
        dense_nodes: Sequence[NodeWithScore],
        sparse_nodes: Sequence[NodeWithScore],
        k0: float = 60.0,
    ) -> List[NodeWithScore]:
        """专利 S_RRF(v_i) = 1/(k0+R_dense) + 1/(k0+R_sparse)。"""
        scores: Dict[str, float] = defaultdict(float)
        node_map: Dict[str, NodeWithScore] = {}

        for rank, node_with_score in enumerate(dense_nodes, start=1):
            node_id = node_with_score.node_id
            scores[node_id] += 1.0 / (k0 + rank)
            node_map.setdefault(node_id, node_with_score)

        for rank, node_with_score in enumerate(sparse_nodes, start=1):
            node_id = node_with_score.node_id
            scores[node_id] += 1.0 / (k0 + rank)
            node_map.setdefault(node_id, node_with_score)

        ordered_ids = sorted(scores, key=lambda nid: scores[nid], reverse=True)
        result: List[NodeWithScore] = []
        for node_id in ordered_ids:
            node_with_score = node_map[node_id]
            node_with_score.score = scores[node_id]
            result.append(node_with_score)
        return result

    @staticmethod
    def _merge_threshold(total_children: int, cfg: Dict[str, Any]) -> int:
        if cfg.get("merge_mode", "fixed") == "ratio":
            ratio = float(cfg.get("merge_ratio", 0.3))
            return max(1, int(math.ceil(max(0.0, ratio) * max(1, total_children))))
        return max(1, int(cfg.get("merge_threshold", 3)))

    def _cache_put(self, key: Tuple, value: List[NodeWithScore]) -> None:
        self._retrieval_cache[key] = list(value)
        while len(self._retrieval_cache) > self._retrieval_cache_limit:
            self._retrieval_cache.pop(next(iter(self._retrieval_cache)))

    def get_node_doc_id(self, node_id: str) -> str:
        """按 Node_ID 返回文档 ID，供 Agent 精读结果回填来源。"""
        node_id = str(node_id or "")
        if not node_id:
            return ""
        node = self._bm25_nodes.get(node_id)
        if node is None:
            if not self.index:
                self.initialize()
            try:
                node = self.index.docstore.get_node(node_id)
            except Exception:
                node = None
        return self._node_doc_id(node) if node is not None else ""

    def get_parent_copy(self, parent_id: str):
        """返回当前异步请求上下文中携带 H_facts 的父节点副本。"""
        return get_request_parent_copy(parent_id)

    def clear_retrieval_cache(self) -> None:
        self._retrieval_cache.clear()


kb_handler = EmeiKnowledgeBase()
