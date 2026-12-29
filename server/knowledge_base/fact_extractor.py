"""
专利 S2/S3 的关键事实抽取与打分。

对应专利：
  Score(s_i, q) = alpha * Sim(s_i, q) + beta * EntityMatch(s_i, F_dim)

实现要点：
  1. 中文分句；
  2. 规则化实体识别（数字/单位/时间/地点/价格词/政策词等），不强制依赖 jieba；
  3. 句子级事实维度识别；
  4. 句向量余弦相似度（带缓存），失败时自动降级为字符 bigram 相似度；
  5. 事实实体密度 EntityMatch；
  6. Top-K 关键事实句抽取，保留来源 node_id 与文献标题。

本模块不导入 configs.settings，也不依赖 LlamaIndex，便于单独测试。
"""
from __future__ import annotations

import hashlib
import os
import re
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np

from .fact_schema import (
    DEFAULT_FACT_TYPE,
    FACT_DIMENSIONS,
    FactSlice,
    merge_dimensions,
)


# =====================================================================
# 可选 jieba：有则用于分词/词性辅助，无则纯规则兜底
# =====================================================================
try:  # pragma: no cover - 取决于运行环境
    import jieba.posseg as _pseg
except Exception:  # pragma: no cover
    _pseg = None


# =====================================================================
# 规则实体
# =====================================================================
@dataclass(frozen=True)
class Entity:
    text: str
    kind: str
    dimension: str = DEFAULT_FACT_TYPE


# =====================================================================
# 可选预训练 NER 后端
# =====================================================================
# 默认 auto：只有显式设置 NER_SPACY_MODEL / NER_HF_MODEL 时才加载，
# 避免无意下载大模型。也可设 NER_BACKEND=spacy|transformers|rules。
#   spaCy:        pip install spacy && python -m spacy download zh_core_web_sm
#   transformers: pip install transformers torch
_PRETRAINED_NER = None
_PRETRAINED_NER_LOADED = False
_NER_LAST_FAILED = ContextVar("ner_last_failed", default=False)


def _load_pretrained_ner():
    global _PRETRAINED_NER, _PRETRAINED_NER_LOADED
    if _PRETRAINED_NER_LOADED:
        if (_PRETRAINED_NER is None
                and os.getenv("NER_STRICT", "0").lower() in ("1", "true", "yes")
                and os.getenv("NER_BACKEND", "auto").lower() in ("spacy", "transformers")):
            _PRETRAINED_NER_LOADED = False
        else:
            return _PRETRAINED_NER

    _PRETRAINED_NER_LOADED = True
    backend = os.getenv("NER_BACKEND", "auto").strip().lower()
    if backend in ("", "rules", "none", "off"):
        return None

    try:
        if backend in ("auto", "spacy") and (
            backend == "spacy" or os.getenv("NER_SPACY_MODEL")
        ):
            import spacy

            model_name = os.getenv("NER_SPACY_MODEL", "zh_core_web_sm")
            _PRETRAINED_NER = ("spacy", model_name, spacy.load(model_name))
            print(f"[NER] 已加载 spaCy 预训练 NER: {model_name}")
            return _PRETRAINED_NER

        if backend in ("auto", "transformers") and (
            backend == "transformers" or os.getenv("NER_HF_MODEL")
        ):
            from transformers import pipeline

            model_name = os.getenv(
                "NER_HF_MODEL", "ckiplab/bert-base-chinese-ner"
            )
            _PRETRAINED_NER = (
                "hf",
                model_name,
                pipeline(
                    "token-classification",
                    model=model_name,
                    aggregation_strategy="simple",
                ),
            )
            print(f"[NER] 已加载 Transformers 预训练 NER: {model_name}")
            return _PRETRAINED_NER
    except Exception as e:
        if os.getenv("NER_STRICT", "0").lower() in ("1", "true", "yes"):
            _PRETRAINED_NER_LOADED = False
            raise RuntimeError(f"预训练 NER 加载失败（NER_STRICT）: {e}") from e
        print(f"[NER] 预训练 NER 加载失败，回退规则/jieba: {e}")

    return None


def _label_to_dimension(label: str) -> str:
    label = (
        str(label or "")
        .upper()
        .replace("B-", "")
        .replace("I-", "")
        .replace("E-", "")
        .replace("S-", "")
    )
    if label in {"LOC", "GPE", "FAC", "LOCATION", "LOCATION_NAME"}:
        return "location"
    if label in {"DATE", "TIME"}:
        return "time"
    return DEFAULT_FACT_TYPE


def _pretrained_entities(text: str) -> List[Entity]:
    loaded = _load_pretrained_ner()
    if not loaded or not text:
        return []

    kind, _model_name, model = loaded
    entities: List[Entity] = []
    try:
        if kind == "spacy":
            doc = model(text)
            for ent in doc.ents:
                entities.append(
                    Entity(
                        text=ent.text,
                        kind="pretrained_spacy",
                        dimension=_label_to_dimension(ent.label_),
                    )
                )
        else:
            for item in model(text):
                word = str(item.get("word") or "").strip()
                if not word:
                    continue
                entities.append(
                    Entity(
                        text=word,
                        kind="pretrained_hf",
                        dimension=_label_to_dimension(
                            item.get("entity_group") or item.get("entity") or ""
                        ),
                    )
                )
    except Exception as e:
        _NER_LAST_FAILED.set(True)
        if os.getenv("NER_STRICT", "0").lower() in ("1", "true", "yes"):
            raise RuntimeError(f"预训练 NER 推理失败（NER_STRICT）: {e}") from e
        print(f"[NER] 预训练 NER 推理失败，回退规则: {e}")
    return entities


def get_ner_backend_info() -> Dict[str, Any]:
    """记录本次实际使用的 NER 后端，便于验收审计。"""
    loaded = _load_pretrained_ner()
    if loaded and not _NER_LAST_FAILED.get():
        kind, model_name, _ = loaded
        return {
            "backend": f"pretrained:{kind}:{model_name}",
            "model": model_name,
            "pretrained": True,
        }
    if _pseg is not None:
        return {"backend": "jieba_pos+rules", "model": "", "pretrained": False}
    return {"backend": "rules", "model": "", "pretrained": False}


# 长单位放前面，避免 "公里" 被 "里" 之类的短模式抢先
_NUM_UNIT_RE = re.compile(
    r"\d+(?:\.\d+)?\s*(?:亿元|万元|千元|元/人|元起|平方米|平方公里|公里|千米|分钟|小时|"
    r"元|块|米|天|年|月|日|人|个|次|件|种|层|级|亩|吨|%|℃|km|m)"
)
_TIME_RE = re.compile(
    r"(?:\d{4}\s*年|\d{1,2}\s*月|\d{1,2}\s*日|"
    r"\d{1,2}\s*[:：]\s*\d{2}|"
    r"周[一二三四五六日天]|上午|下午|晚上|清晨|傍晚|节假日|旺季|淡季|周末)"
)
_LOCATION_RE = re.compile(
    r"([\u4e00-\u9fa5]{2,6}?)(山|寺|池|峰|洞|湖|镇|村|县|市|省|"
    r"景区|景点|博物馆|古镇|公园|广场|车站|机场|峡谷|瀑布|草原|"
    r"佛|塔|桥|宫|庙|祠|陵|园|岛|湾|河|江|溪|谷|岭|岩|泉|堰)"
)
_LOCATION_STOP_RE = re.compile(
    r"[和与及的在是有为对从到把被让给跟同或]|"
    r"门票|票价|价格|开放|时间|节假日|变化|多少|怎么|什么|哪里|是否|"
    r"请问|介绍|位于|距离|海拔|面积"
)
_ETHNIC_RE = re.compile(r"([\u4e00-\u9fa5]{1,4}?)(族)")
_ETHNIC_STOP_RE = re.compile(
    r"(?:先秦|秦朝|秦代|汉朝|汉代|唐朝|唐代|宋朝|宋代|元朝|元代|明朝|明代|清朝|清代)|"
    r"[和与及的在是有为对从到把被让给跟同或]"
)
_DYNASTY_RE = re.compile(
    r"(?:先秦|秦朝|秦代|汉朝|汉代|唐朝|唐代|宋朝|宋代|元朝|元代|明朝|明代|清朝|清代)"
)
_PRICE_WORD_RE = re.compile(
    r"门票|票价|价格|收费|费用|优惠|免费|免票|半价|成人票|学生票|儿童票|套票"
)
_TIME_WORD_RE = re.compile(r"开放时间|营业时间|预约时间|演出时间|节庆时间")
_POLICY_WORD_RE = re.compile(
    r"政策|规定|要求|禁止|允许|限流|预约|实名|例外|条件|优惠|免票|退改|"
    r"不打折|打折|闭馆|闭园|停业|涨价|降价"
)
_QUANTITY_WORD_RE = re.compile(
    r"数量|规格|尺寸|重量|容量|长度|宽度|高度|面积|体积|海拔|距离|人数|次数"
)
_STANDALONE_NUMBER_RE = re.compile(r"\d{2,}(?:\.\d+)?")


def _unit_dimension(unit_text: str) -> str:
    if any(u in unit_text for u in ("元", "块", "元/人", "元起")):
        return "price"
    if any(u in unit_text for u in ("年", "月", "日", "小时", "分钟", "点", "天")):
        return "time"
    # 米/公里/海拔/面积等统一归入数量规格；句子维度会结合上下文再判断
    return "quantity"


def extract_entities(text: str) -> List[Entity]:
    """规则化实体抽取。返回去重后的 Entity 列表。"""
    if not text:
        return []

    entities: List[Entity] = []
    seen: set[Tuple[str, str]] = set()

    def add(value: str, kind: str, dimension: str) -> None:
        value = (value or "").strip()
        if not value:
            return
        key = (value, kind)
        if key in seen:
            return
        seen.add(key)
        entities.append(Entity(text=value, kind=kind, dimension=dimension))

    for match in _NUM_UNIT_RE.finditer(text):
        value = match.group(0)
        add(value, "measure", _unit_dimension(value))

    for match in _TIME_RE.finditer(text):
        add(match.group(0), "time", "time")

    for match in _LOCATION_RE.finditer(text):
        name = match.group(1) + match.group(2)
        # 处理“门票价格和洗象池”这类粘连：在最后一个连接词后截断
        stops = list(_LOCATION_STOP_RE.finditer(name))
        if stops:
            name = name[stops[-1].end():]
        if len(name) >= 2:
            add(name, "location", "location")

    for match in _PRICE_WORD_RE.finditer(text):
        add(match.group(0), "price_term", "price")

    for match in _TIME_WORD_RE.finditer(text):
        add(match.group(0), "time_term", "time")

    for match in _POLICY_WORD_RE.finditer(text):
        add(match.group(0), "policy_term", "policy")

    for match in _QUANTITY_WORD_RE.finditer(text):
        add(match.group(0), "quantity_term", "quantity")

    for match in _DYNASTY_RE.finditer(text):
        add(match.group(0), "dynasty", "time")

    for match in _ETHNIC_RE.finditer(text):
        name = match.group(1) + match.group(2)
        stops = list(_ETHNIC_STOP_RE.finditer(name))
        if stops:
            name = name[stops[-1].end():]
        if len(name) >= 2:
            add(name, "ethnic", DEFAULT_FACT_TYPE)

    for match in _STANDALONE_NUMBER_RE.finditer(text):
        add(match.group(0), "number", DEFAULT_FACT_TYPE)

    # 可选：jieba 词性标注作为轻量 NER 补充（ns=地名, nr=人名,
    # nt=机构, nz=专名, t=时间, m=数词）。没有 jieba 时完全跳过，
    # 不影响上面的规则抽取。
    if _pseg is not None:
        try:
            for pair in _pseg.cut(text):
                word = (pair.word or "").strip()
                flag = pair.flag or ""
                if not word:
                    continue
                if flag.startswith("ns"):
                    add(word, "jieba_location", "location")
                elif flag.startswith("nr"):
                    add(word, "jieba_person", DEFAULT_FACT_TYPE)
                elif flag.startswith("nt"):
                    add(word, "jieba_org", DEFAULT_FACT_TYPE)
                elif flag.startswith("nz"):
                    add(word, "jieba_proper", DEFAULT_FACT_TYPE)
                elif flag.startswith("t"):
                    add(word, "jieba_time", "time")
                elif flag.startswith("m"):
                    add(word, "jieba_number", DEFAULT_FACT_TYPE)
        except Exception:
            pass

    # 预训练 NER（可选；未配置时 _pretrained_entities 返回空）
    for entity in _pretrained_entities(text):
        add(entity.text, entity.kind, entity.dimension)

    return entities


def _token_count(text: str) -> int:
    if _pseg is not None:
        try:
            return max(1, len(list(_pseg.cut(text))))
        except Exception:
            pass
    return max(1, len(re.findall(r"[\u4e00-\u9fa5]|[A-Za-z]+|\d+(?:\.\d+)?", text)))


def tokenize_text(text: str) -> List[str]:
    """
    供 BM25 使用的最小分词单元。

    有 jieba 时用词性分词；没有时用“英文/数字词 + 单字 + 中文 bigram”，
    保证中文实体（如“洗象池”“票价”）在无额外依赖时仍可被检索到。
    """
    raw = str(text or "").lower()
    if not raw.strip():
        return []

    if _pseg is not None:
        try:
            return [pair.word.strip() for pair in _pseg.cut(raw) if pair.word.strip()]
        except Exception:
            pass

    words = re.findall(r"[a-z0-9]+(?:\.[0-9]+)?", raw)
    chars = re.findall(r"[\u4e00-\u9fa5]", raw)
    bigrams = ["".join(chars[i : i + 2]) for i in range(len(chars) - 1)]
    return words + chars + bigrams


def classify_text_dimensions(text: str) -> List[str]:
    """识别文本覆盖的文旅事实维度，按 FACT_DIMENSIONS 顺序返回。"""
    found: set[str] = set()
    for entity in extract_entities(text):
        if entity.dimension in FACT_DIMENSIONS:
            found.add(entity.dimension)
    return [key for key in FACT_DIMENSIONS if key in found]


_PRIMARY_DIMENSION_ORDER = ("policy", "price", "time", "location", "quantity")


def primary_dimension(dimensions: Sequence[str]) -> str:
    """多维度句子的事实类型：政策/价格等强事实优先于泛时间/地点。"""
    values = set(dimensions or [])
    for key in _PRIMARY_DIMENSION_ORDER:
        if key in values:
            return key
    return dimensions[0] if dimensions else DEFAULT_FACT_TYPE


def entity_match(sentence: str, dimensions: Sequence[str] | None = None, density_scale: float = 1.0) -> float:
    """
    专利事实实体密度：
      EntityMatch = 命中目标维度的有效实体数 / 句子分词长度

    density_scale 仅为实验可调系数，默认 1.0，不改变专利公式的排序口径。
    """
    target = set(dimensions or [])
    entities = extract_entities(sentence)
    if target:
        valid = {e.text for e in entities if e.dimension in target}
    else:
        valid = {e.text for e in entities if e.dimension in FACT_DIMENSIONS}
    if not valid:
        return 0.0
    density = len(valid) / _token_count(sentence)
    return max(0.0, min(1.0, density * float(density_scale)))


# =====================================================================
# 分句
# =====================================================================
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[。！？!?；;])\s*|\n+")


_SENTENCE_TRIM = "。！？!?；;，,、 \n\t"
_FACT_CHAR_RE = re.compile(r"[\u4e00-\u9fa5A-Za-z0-9]")


def _is_usable_sentence(sentence: str) -> bool:
    """短事实也必须保留：'免费。'、'闭馆。' 是有信息量的句子。"""
    core = sentence.strip(_SENTENCE_TRIM)
    return len(core) >= 2 and bool(_FACT_CHAR_RE.search(core))


def split_sentences(text: str, max_chars: int = 300) -> List[str]:
    """按中文标点/换行分句；过长句再按逗号切成可检索片段。"""
    if not text:
        return []

    raw_sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(text) if s and s.strip()]
    result: List[str] = []

    for sentence in raw_sentences:
        if len(sentence) <= max_chars:
            if _is_usable_sentence(sentence):
                result.append(sentence)
            continue

        # 长句按逗号/分号切块，避免一条事实被截断丢数字
        parts = re.split(r"(?<=[，,、；;])", sentence)
        buffer = ""
        for part in parts:
            if not part:
                continue
            if len(buffer) + len(part) <= max_chars:
                buffer += part
            else:
                if _is_usable_sentence(buffer):
                    result.append(buffer.strip())
                buffer = part
        if _is_usable_sentence(buffer):
            result.append(buffer.strip())

    return result


# =====================================================================
# 相似度
# =====================================================================
_EMBED_CACHE: Dict[str, List[float]] = {}
_EMBED_CACHE_LIMIT = 2000


def _cache_key(text: str) -> str:
    return hashlib.md5(text.encode("utf-8", errors="ignore")).hexdigest()


def _normalize_for_compare(text: str) -> str:
    return re.sub(r"[\s，。！？、；：,.!?;:《》\"'“”‘’（）()【】\[\]]+", "", text or "").lower()


def _char_bigrams(text: str) -> set[str]:
    normalized = _normalize_for_compare(text)
    if len(normalized) < 2:
        return {normalized} if normalized else set()
    return {normalized[i : i + 2] for i in range(len(normalized) - 1)}


def lexical_similarity(query: str, sentence: str) -> float:
    """字符 bigram Jaccard，作为 embedding 不可用时的确定性降级。"""
    q = _char_bigrams(query)
    s = _char_bigrams(sentence)
    if not q or not s:
        return 0.0
    inter = len(q & s)
    union = len(q | s)
    score = inter / union if union else 0.0
    # 原句包含完整查询时给一点加成
    if _normalize_for_compare(query) and _normalize_for_compare(query) in _normalize_for_compare(sentence):
        score = min(1.0, score + 0.15)
    return max(0.0, min(1.0, score))


def _embed_texts(texts: Sequence[str], embed_model: Any) -> Optional[List[np.ndarray]]:
    if embed_model is None or not texts:
        return None

    keys = [_cache_key(t) for t in texts]
    missing_indices = [i for i, key in enumerate(keys) if key not in _EMBED_CACHE]

    if missing_indices:
        missing_texts = [texts[i] for i in missing_indices]
        try:
            try:
                vectors = embed_model.get_text_embedding_batch(missing_texts, show_progress=False)
            except TypeError:
                vectors = embed_model.get_text_embedding_batch(missing_texts)
        except Exception:
            return None

        if len(vectors) != len(missing_texts):
            return None

        for idx, vector in zip(missing_indices, vectors):
            _EMBED_CACHE[keys[idx]] = [float(x) for x in vector]
            if len(_EMBED_CACHE) > _EMBED_CACHE_LIMIT:
                _EMBED_CACHE.pop(next(iter(_EMBED_CACHE)))

    return [np.asarray(_EMBED_CACHE[key], dtype=np.float32) for key in keys]


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom <= 0:
        return 0.0
    return float(np.dot(a, b) / denom)


# =====================================================================
# 打分与 Top-K
# =====================================================================
class FactScoringError(RuntimeError):
    """严格模式下，句向量评分失败时抛出，避免把降级结果当作余弦公式结果。"""


def score_candidates(
    query: str,
    items: Sequence[Dict[str, Any]],
    alpha: float = 0.65,
    beta: float = 0.35,
    density_scale: float = 1.0,
    embed_model: Any = None,
    strict_scoring: bool = False,
    candidates: Optional[list] = None,
) -> List[FactSlice]:
    """
    对候选句打分。

    items 每项：
      {"node_id", "source", "sentence", "sentence_index"}
    """
    if not query or not items:
        return []

    sentences = [str(item.get("sentence") or "") for item in items]

    sims: Optional[List[float]] = None
    if embed_model is None:
        sims = [lexical_similarity(query, sentence) for sentence in sentences]
        scoring_method = "lexical_no_embedding"
    else:
        embeddings = _embed_texts([query, *sentences], embed_model)
        if embeddings is not None and len(embeddings) == len(sentences) + 1:
            query_vec = embeddings[0]
            sims = [_cosine(query_vec, vec) for vec in embeddings[1:]]
            scoring_method = "cosine"
        else:
            if strict_scoring:
                raise FactScoringError(
                    "句向量评分失败；严格模式下不使用字符相似度降级"
                )
            sims = [lexical_similarity(query, sentence) for sentence in sentences]
            scoring_method = "lexical_fallback"

    facts: List[FactSlice] = []
    for item, sentence, sim in zip(items, sentences, sims):
        if not sentence.strip():
            continue
        token = _NER_LAST_FAILED.set(False)
        try:
            dimensions = classify_text_dimensions(sentence)
            if not dimensions:
                dimensions = classify_text_dimensions(query)
            density = entity_match(sentence, dimensions, density_scale=density_scale)
            ner_backend = get_ner_backend_info()["backend"]
        finally:
            _NER_LAST_FAILED.reset(token)
        score = float(alpha) * sim + float(beta) * density
        fact_type = primary_dimension(dimensions)
        if candidates is not None:
            candidates.append({
                "content": sentence.strip(), "node": str(item.get("node_id") or ""),
                "source": str(item.get("source") or "未知来源"), "kind": fact_type,
                "method": scoring_method, "similarity": float(sim), "density": density,
                "alpha": alpha, "beta": beta, "score": float(score),
            })
        facts.append(
            FactSlice(
                fact_type=fact_type,
                content=sentence.strip(),
                source=str(item.get("source") or "未知来源"),
                score=score,
                node_id=str(item.get("node_id") or ""),
                dimensions=merge_dimensions(dimensions, [fact_type]),
                sentence_index=int(item.get("sentence_index") or -1),
                scoring_method=scoring_method,
                ner_backend=str(ner_backend),
            )
        )
    return facts


def _node_content(node: Any) -> str:
    try:
        return node.get_content()
    except Exception:
        return str(getattr(node, "text", "") or "")


def _node_source(node: Any) -> str:
    metadata = getattr(node, "metadata", {}) or {}
    return str(
        metadata.get("document_title")
        or metadata.get("file_name")
        or metadata.get("title")
        or "未知文献"
    )


def select_top_k_facts(
    query: str,
    nodes: Sequence[Any],
    top_k: int = 5,
    alpha: float = 0.65,
    beta: float = 0.35,
    density_scale: float = 1.0,
    embed_model: Any = None,
    max_sentences_per_node: int = 80,
    max_nodes: int = 8,
    max_node_chars: int = 6000,
    strict_scoring: bool = False,
    candidates: Optional[list] = None,
) -> List[FactSlice]:
    """
    从命中叶子节点中按查询抽取 Top-K 关键事实句。

    这是专利 S25 的工程实现：在父节点折叠替换前，先把可能丢失的
    数字、单位、时间、地点、政策条件按查询相关性保留下来。
    """
    if not query or not nodes:
        return []

    items: List[Dict[str, Any]] = []
    seen_sentences: set[str] = set()

    for node in list(nodes)[:max_nodes]:
        # 兼容 NodeWithScore
        base_node = getattr(node, "node", node)
        node_id = str(getattr(base_node, "node_id", "") or "")
        source = _node_source(base_node)
        content = _node_content(base_node)
        if max_node_chars and max_node_chars > 0:
            content = content[:max_node_chars]

        sentences = split_sentences(content)
        if max_sentences_per_node and max_sentences_per_node > 0:
            sentences = sentences[:max_sentences_per_node]
        for idx, sentence in enumerate(sentences):
            normalized = _normalize_for_compare(sentence)
            if not normalized or normalized in seen_sentences:
                continue
            seen_sentences.add(normalized)
            items.append(
                {
                    "node_id": node_id,
                    "source": source,
                    "sentence": sentence,
                    "sentence_index": idx,
                }
            )

    facts = score_candidates(
        query=query,
        items=items,
        alpha=alpha,
        beta=beta,
        density_scale=density_scale,
        embed_model=embed_model,
        strict_scoring=strict_scoring,
        candidates=candidates,
    )

    facts.sort(key=lambda f: f.score, reverse=True)

    selected: List[FactSlice] = []
    seen_fact_content: set[str] = set()
    for fact in facts:
        normalized = _normalize_for_compare(fact.content)
        if not normalized or normalized in seen_fact_content:
            continue
        seen_fact_content.add(normalized)
        selected.append(fact)
        if len(selected) >= top_k:
            break

    if candidates is not None:
        candidates.sort(key=lambda row: row["score"], reverse=True)
        chosen = {(f.node_id, f.content) for f in selected}
        for row in candidates:
            row["selected"] = (row["node"], row["content"]) in chosen
    return selected
