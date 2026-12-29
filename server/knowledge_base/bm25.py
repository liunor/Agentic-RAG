"""
专利 S33：可配置 k1 / b 的 BM25 稀疏打分器。

专利公式：
  Score(D, e) = Σ_{t∈e} IDF(t) · TF(t,D)·(k1+1)
                / [TF(t,D) + k1·(1 - b + b·|D|/avgdl)]

其中：
  e      缺失实体（分词后得到词项 t）
  D      全量非结构化数据库中的候选文本段落
  k1     词频饱和控制参数，专利优选 [1.2, 2.0]
  b      长度归一化参数，专利优选 [0.5, 0.8]

实现说明：
  - IDF 采用 BM25 常用的 log(1 + (N-df+0.5)/(df+0.5))，避免负值；
  - 分词复用 fact_extractor.tokenize_text：有 jieba 用 jieba，无 jieba
    则用“英数词 + 单字 + 中文 bigram”，不新增强制依赖；
  - 索引只建在叶子原文上（父节点是摘要，不是“非结构化原文段落”）。
"""
from __future__ import annotations

import math
from collections import Counter
from typing import Dict, List, Sequence, Tuple

from server.knowledge_base.fact_extractor import tokenize_text


class BM25Index:
    """轻量、纯 Python 的 BM25 索引。"""

    def __init__(self, k1: float = 1.5, b: float = 0.75):
        self.k1 = float(k1)
        self.b = float(b)
        self.doc_ids: List[str] = []
        self.doc_lengths: List[int] = []
        self.term_freqs: List[Counter] = []
        self.idf: Dict[str, float] = {}
        self.avgdl: float = 0.0
        self._fitted = False

    def fit(self, documents: Sequence[Tuple[str, str]]) -> "BM25Index":
        """
        documents: [(doc_id, text), ...]
        """
        self.doc_ids = []
        self.doc_lengths = []
        self.term_freqs = []
        document_frequency: Counter = Counter()

        for doc_id, text in documents:
            tokens = tokenize_text(text)
            if not tokens:
                tokens = [""]

            tf = Counter(tokens)
            self.doc_ids.append(str(doc_id))
            self.doc_lengths.append(len(tokens))
            self.term_freqs.append(tf)
            document_frequency.update(tf.keys())

        total_docs = len(self.doc_ids)
        self.avgdl = (
            sum(self.doc_lengths) / total_docs if total_docs else 0.0
        )

        self.idf = {}
        for term, df in document_frequency.items():
            if not term:
                continue
            self.idf[term] = math.log(
                1.0 + (total_docs - df + 0.5) / (df + 0.5)
            )

        self._fitted = True
        return self

    def search(self, query: str, top_k: int = 10) -> List[Tuple[str, float]]:
        """返回 [(doc_id, bm25_score), ...]，按分数降序。"""
        if not self._fitted or not self.doc_ids or not query:
            return []

        query_terms = list(dict.fromkeys(tokenize_text(query)))
        if not query_terms:
            return []

        scores: List[Tuple[str, float]] = []
        for idx, doc_id in enumerate(self.doc_ids):
            tf = self.term_freqs[idx]
            doc_len = self.doc_lengths[idx]
            length_norm = 1.0 - self.b + self.b * (
                doc_len / self.avgdl if self.avgdl > 0 else 1.0
            )

            score = 0.0
            for term in query_terms:
                freq = tf.get(term, 0)
                if freq <= 0:
                    continue
                idf = self.idf.get(term, 0.0)
                if idf <= 0:
                    continue
                denominator = freq + self.k1 * length_norm
                if denominator <= 0:
                    continue
                score += idf * freq * (self.k1 + 1.0) / denominator

            if score > 0:
                scores.append((doc_id, score))

        scores.sort(key=lambda item: item[1], reverse=True)
        return scores[:top_k]
