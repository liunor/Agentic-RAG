"""
专利 S2/S3 事实保留核心算法的纯 Python 自测。

运行方式（不依赖项目 .venv）：
    python tests/test_fact_retention.py
或：
    pytest tests/test_fact_retention.py -q
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

# 允许直接 python tests/test_fact_retention.py
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from server.knowledge_base.confidence import (  # noqa: E402
    apply_context_budget,
    compute_confidence,
    dimension_coverage_gaps,
    entity_difference,
    find_missing_entities,
)
from server.knowledge_base.bm25 import BM25Index  # noqa: E402
from server.knowledge_base.fact_extractor import (  # noqa: E402
    FactScoringError,
    classify_text_dimensions,
    entity_match,
    extract_entities,
    get_ner_backend_info,
    primary_dimension,
    score_candidates,
    select_top_k_facts,
    split_sentences,
)
from server.knowledge_base.fact_schema import (  # noqa: E402
    FactSlice,
    parse_facts,
    serialize_facts,
)


def test_split_sentences():
    sentences = split_sentences("成人票价格为160元。开放时间为8:00-17:00，节假日提前至6:30。")
    assert len(sentences) == 2
    assert "160元" in sentences[0]
    assert "6:30" in sentences[1]


def test_split_sentences_keeps_short_facts():
    sentences = split_sentences("免费。闭馆。")
    assert sentences == ["免费。", "闭馆。"]


def test_short_policy_fact_dimension():
    sentence = "节假日不打折。"
    dimensions = classify_text_dimensions(sentence)
    assert "policy" in dimensions
    assert primary_dimension(dimensions) == "policy"

    facts = score_candidates(
        query="节假日门票有优惠吗",
        items=[
            {
                "node_id": "n1",
                "source": "门票.md",
                "sentence": sentence,
                "sentence_index": 0,
            }
        ],
        embed_model=None,
    )
    assert facts and facts[0].fact_type == "policy"


def test_strict_scoring_does_not_silently_fallback():
    class BadEmbed:
        def get_text_embedding_batch(self, *args, **kwargs):
            raise RuntimeError("embedding unavailable")

    items = [
        {
            "node_id": "n1",
            "source": "ticket.md",
            "sentence": "成人票价格为160元。",
            "sentence_index": 0,
        }
    ]
    try:
        score_candidates(
            query="门票价格",
            items=items,
            embed_model=BadEmbed(),
            strict_scoring=True,
        )
    except FactScoringError:
        pass
    else:
        raise AssertionError("strict scoring should raise on embedding failure")

    facts = score_candidates(
        query="门票价格",
        items=items,
        embed_model=BadEmbed(),
        strict_scoring=False,
    )
    assert facts and facts[0].scoring_method == "lexical_fallback"


def test_live_pretrained_ner_if_configured():
    """设置 NER_BACKEND=spacy|transformers 时用于真实模型验收。"""
    backend = os.getenv("NER_BACKEND", "").strip().lower()
    if backend not in {"spacy", "transformers"}:
        return
    info = get_ner_backend_info()
    assert info["pretrained"] is True, info
    assert ":" in info["backend"], info


def test_pretrained_ner_backend_hook():
    import server.knowledge_base.fact_extractor as fe

    class FakeNer:
        def __call__(self, text):
            return [{"word": "峨眉山", "entity_group": "LOC"}]

    old_loaded = fe._PRETRAINED_NER_LOADED
    old_ner = fe._PRETRAINED_NER
    try:
        fe._PRETRAINED_NER_LOADED = True
        fe._PRETRAINED_NER = ("hf", "fake-model", FakeNer())
        entities = fe.extract_entities("峨眉山")
        assert any(entity.kind == "pretrained_hf" for entity in entities)
        assert any(
            entity.text == "峨眉山" and entity.dimension == "location"
            for entity in entities
        )
        info = fe.get_ner_backend_info()
        assert info["pretrained"] is True
        assert info["backend"] == "pretrained:hf:fake-model"
    finally:
        fe._PRETRAINED_NER_LOADED = old_loaded
        fe._PRETRAINED_NER = old_ner


def test_classify_dimensions():
    assert classify_text_dimensions("成人票价格为160元。") == ["price"]
    assert classify_text_dimensions("开放时间为8:00-17:00。") == ["time"]
    assert "location" in classify_text_dimensions("景区位于峨眉山市。")
    assert "policy" in classify_text_dimensions("节假日实行限流政策。")
    assert "quantity" in classify_text_dimensions("海拔3079米。")


def test_entity_extraction_does_not_glue_query_phrases():
    query = "峨眉山门票价格和洗象池的开放时间在节假日是否有变化？"
    names = {entity.text for entity in extract_entities(query)}
    assert "峨眉山" in names
    assert "洗象池" in names
    assert "峨眉山门票价格和洗象池" not in names


def test_entity_difference():
    query = "峨眉山门票价格和洗象池的开放时间在节假日是否有变化？"
    context = "峨眉山门票160元，节假日开放时间为8:00-17:00。"
    missing = entity_difference(query, context)
    assert "洗象池" in missing
    # 上下文没有出现“价格”二字时，也应当被识别为缺失线索
    assert any("价格" in item for item in missing)


def test_dimension_coverage_gap():
    query = "洗象池的开放时间"
    context = "洗象池位于峨眉山中段，海拔约2070米。"
    gaps = dimension_coverage_gaps(query, context)
    assert "洗象池" in gaps
    # 开启维度检查后，纯实体差集为空也能找到缺口
    assert "洗象池" in find_missing_entities(query, context, enable_dimension_check=True)


def test_confidence_bands():
    high = compute_confidence([0.82, 0.80, 0.84], lambda_=1.0, tau_low=0.55, tau_high=0.75)
    assert high.band == "high"
    ambiguous = compute_confidence([0.62, 0.58, 0.60], lambda_=1.0, tau_low=0.55, tau_high=0.75)
    assert ambiguous.band == "ambiguous"
    low = compute_confidence([0.30, 0.35], lambda_=1.0, tau_low=0.55, tau_high=0.75)
    assert low.band == "low"


def test_confidence_preserves_negative_cosine():
    result = compute_confidence([-0.5, -0.3], lambda_=1.0, tau_low=0.55, tau_high=0.75)
    assert result.mean < 0
    assert result.score <= result.mean + 1e-9
    assert result.band == "low"


def test_context_budget_prioritizes_facts():
    items = [
        {
            "content": "父摘要" * 200,
            "source": "a.md",
            "type": "section_summary",
        },
        {
            "content": "成人票价格为160元。",
            "source": "ticket.md",
            "type": "key_fact",
            "fact_type": "price",
        },
        {
            "content": "节假日不打折。",
            "source": "policy.md",
            "type": "supplement",
            "entity": "打折",
        },
    ]
    selected, used = apply_context_budget(items, max_chars=220)
    types = [item["type"] for item in selected]
    assert "key_fact" in types
    assert "supplement" in types
    assert "section_summary" not in types
    assert used <= 220


def test_entity_match():
    sentence = "成人票价格为160元，儿童票80元。"
    assert entity_match(sentence, ["price"]) > 0.2


def test_fact_serialization_roundtrip():
    fact = FactSlice(
        fact_type="price",
        content="成人票价格为160元。",
        source="峨眉山门票.md",
        score=0.88,
        node_id="node-1",
        dimensions=["price"],
    )
    payload = serialize_facts([fact])
    parsed = parse_facts(payload)
    assert len(parsed) == 1
    assert parsed[0].content == fact.content
    assert parsed[0].source == fact.source


def test_bm25_prefers_entity_document():
    index = BM25Index(k1=1.5, b=0.75)
    index.fit(
        [
            ("doc-xixiangchi", "洗象池位于峨眉山中段，海拔约2070米。"),
            ("doc-ticket", "峨眉山景区成人票价格为160元，儿童票80元。"),
            ("doc-yizu", "彝族火把节是重要的传统节日。"),
        ]
    )
    results = index.search("洗象池开放时间", top_k=3)
    assert results
    assert results[0][0] == "doc-xixiangchi"
    assert results[0][1] > 0


def test_bm25_k1_b_are_configurable():
    docs = [
        ("d1", "洗象池 洗象池 洗象池 开放时间"),
        ("d2", "洗象池 位于 峨眉山"),
    ]
    weak = BM25Index(k1=1.2, b=0.5).fit(docs).search("洗象池", top_k=2)
    strong = BM25Index(k1=2.0, b=0.8).fit(docs).search("洗象池", top_k=2)
    assert weak and strong
    assert weak[0][0] == "d1"
    assert strong[0][0] == "d1"


def test_bm25_search_all_candidates_for_s34():
    docs = [
        (f"noise-{i}", "无关内容 " + "价格 " * (i + 1))
        for i in range(20)
    ]
    docs.append(("target", "洗象池开放时间为8:00-17:00，节假日提前至6:30。"))
    index = BM25Index(k1=1.5, b=0.75).fit(docs)

    # S34 必须先看全库再过滤完整实体，不能只截前 12 条候选
    results = index.search("洗象池", top_k=len(docs))
    assert any(doc_id == "target" for doc_id, _ in results)


class _FakeNode:
    def __init__(self, text: str):
        self.text = text
        self.node_id = "fake-node"
        self.metadata = {"document_title": "峨眉山门票.md"}

    def get_content(self) -> str:
        return self.text


def test_select_top_k_facts_keeps_numbers_and_sources():
    text = (
        "峨眉山景区成人票价格为160元，儿童票80元。"
        "开放时间为8:00-17:00，节假日提前至6:30。"
        "洗象池位于峨眉山中段，海拔约2070米。"
    )
    facts = select_top_k_facts(
        query="峨眉山门票价格和洗象池的开放时间",
        nodes=[_FakeNode(text)],
        top_k=4,
        embed_model=None,
    )
    assert facts
    combined = "\n".join(fact.content for fact in facts)
    assert "160元" in combined
    assert "8:00-17:00" in combined
    assert all(fact.source == "峨眉山门票.md" for fact in facts)
    assert all(fact.scoring_method == "lexical_no_embedding" for fact in facts)
    assert all(fact.ner_backend for fact in facts)


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    test_functions = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    for test_function in test_functions:
        test_function()
        print(f"PASS {test_function.__name__}")
    print(f"\nAll {len(test_functions)} fact-retention tests passed.")
