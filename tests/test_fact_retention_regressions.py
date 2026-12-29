import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from server.knowledge_base.fact_extractor import select_top_k_facts


class FactRetentionRegressionTests(unittest.IsolatedAsyncioTestCase):
    def test_ninth_leaf_can_supply_a_fact_after_the_old_cutoffs(self):
        nodes = [
            SimpleNamespace(node_id=str(i), text="山路弯曲。", metadata={})
            for i in range(1, 9)
        ]
        nodes.append(SimpleNamespace(
            node_id="9",
            text="山路弯曲。" * 1300 + "洗象池门票价格为160元。",
            metadata={},
        ))
        facts = select_top_k_facts(
            query="洗象池门票价格",
            nodes=nodes,
            top_k=1,
            max_nodes=len(nodes),
            max_sentences_per_node=0,
            max_node_chars=0,
        )
        self.assertEqual([(fact.node_id, fact.content) for fact in facts], [
            ("9", "洗象池门票价格为160元。"),
        ])

    async def test_supplement_label_does_not_count_as_entity_coverage(self):
        from server.agent.nodes import rag_nodes

        state = {
            "query": "洗象池",
            "missing_entities": ["洗象池"],
            "raw_dense_scores": {"leaf": 0.65},
            "has_key_facts": True,
        }
        paragraph = {"content": "山路弯曲。", "entity": "洗象池", "node_id": "extra"}
        with (
            patch.object(rag_nodes, "settings", SimpleNamespace(rag_fact_config={})),
            patch.object(rag_nodes.kb_handler, "supplement_by_entities", return_value=[paragraph]),
        ):
            update = await rag_nodes.graph_leap_node(state)
            result = await rag_nodes.grader_node({**state, **update})

        self.assertIn("洗象池", rag_nodes.format_context(update["rag_context"]))
        self.assertIn("洗象池", result["missing_entities"])
        self.assertFalse(result["rag_judgement_passed"])

    async def test_failed_read_does_not_become_evidence_or_a_visit(self):
        from langchain_core.messages import AIMessage
        from server.agent.nodes import rag_nodes
        from server.tools.rag_tools import read_chunk

        call = {"name": "read_chunk", "args": {"node_id": "empty"}, "id": "read-1", "type": "tool_call"}
        chunk = SimpleNamespace(get_content=lambda **kwargs: "  ")
        with (
            patch.object(rag_nodes.kb_handler, "index", object()),
            patch.object(rag_nodes.kb_handler, "get_parent_copy", return_value=chunk),
        ):
            failure = await read_chunk.ainvoke(call)
        self.assertEqual(failure.status, "error")

        response = {"messages": [AIMessage(content="", tool_calls=[call]), failure,
                                 AIMessage(content="未能读取文档。")]}
        app = SimpleNamespace(ainvoke=AsyncMock(return_value=response))
        with (
            patch.object(rag_nodes, "settings", SimpleNamespace(rag_fact_config={})),
            patch.object(rag_nodes, "get_prompt", return_value="{judgement_reason_str}"),
            patch.object(rag_nodes, "get_rag_llm"),
            patch.object(rag_nodes, "get_rag_retrieve_llm") as extractor,
            patch.object(rag_nodes, "create_react_agent", return_value=app),
            patch.object(rag_nodes.kb_handler, "retrieve_with_rerank", return_value=[]),
            patch.object(rag_nodes, "_collect_pdf_context", AsyncMock(return_value=([], {}))),
            patch.object(rag_nodes, "_resolve_tool_doc_id") as resolve_source,
        ):
            result = await rag_nodes.rag_retrieve_node({"query": "洗象池"})

        self.assertEqual(result["visited_nodes"], [])
        self.assertFalse(result["has_deep_read"])
        self.assertEqual(result["rag_context"], [])
        extractor.return_value.with_structured_output.assert_not_called()
        resolve_source.assert_not_called()
