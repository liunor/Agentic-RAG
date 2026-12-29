"""
RAG 评测框架 — 数据集 Schema 定义

黄金数据集格式：
每条样本包含三个核心字段（端到端评测必需）：
  1. question        : 用户问题
  2. ground_truth    : 标准参考答案
  3. reference_chunks: 理想情况下应该被召回的参考区块列表

PDF 专项评测额外字段：
  4. eval_type       : "text" | "table" | "chart" | "ocr" | "mixed"
  5. expected_pages  : 答案应该来自的页码列表
  6. expected_doc    : 答案应该来自的文档名

使用方法：
  dataset = EvalDataset.from_json("tests/rag_eval/dataset/your_dataset.json")
  for sample in dataset.samples:
      # run your RAG pipeline and fill in actual results
      sample.actual_answer = "..."
      sample.retrieved_chunks = [...]
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import List, Optional, Literal
from pydantic import BaseModel, Field


# =====================================================================
# 参考区块（黄金数据集中的标准召回区块）
# =====================================================================

class ReferenceChunk(BaseModel):
    """黄金数据集中的一条参考区块（理论上应被召回）"""
    text: str                               # 参考文本内容（关键段落/句子即可，不必全文）
    source: str = ""                        # 来源文档名（如 "合同.pdf"）
    page_num: Optional[int] = None          # 页码（PDF 专用）
    section_path: List[str] = Field(default_factory=list)  # 章节路径
    chunk_type: Literal["text", "table", "image_summary"] = "text"


# =====================================================================
# 单条评测样本
# =====================================================================

class EvalSample(BaseModel):
    """一条完整的评测样本（黄金数据 + 实际运行结果）"""

    # ---------- 黄金数据（手工标注，提前准备）----------
    id: str = ""
    question: str
    ground_truth: str                           # 标准参考答案
    reference_chunks: List[ReferenceChunk] = Field(default_factory=list)
    # 人工标注事实及人工审核结果；缺少审核时不产生准确率。
    reference_facts: List[dict] = Field(default_factory=list)
    fact_judgments: List[dict] = Field(default_factory=list)

    # PDF 专项字段
    eval_type: Literal["text", "table", "chart", "ocr", "mixed"] = "text"
    expected_pages: List[int] = Field(default_factory=list)   # 答案应出自的页码
    expected_doc: str = ""                      # 答案应出自的文档

    # ---------- 实际运行结果（评测时自动填充）----------
    actual_answer: str = ""                     # RAG 实际生成的答案
    retrieved_chunks: List[dict] = Field(default_factory=list)
    # retrieved_chunks 格式：
    # [{"chunk_id": "...", "text": "...", "metadata": {...}, "score": 0.9}]

    # ---------- 各层评测得分（评测器计算后填充）----------
    scores: dict = Field(default_factory=dict)
    # 示例：
    # {
    #   "context_precision": 0.8,
    #   "context_recall": 0.75,
    #   "faithfulness": 0.9,
    #   "answer_relevancy": 0.85,
    #   "pdf_chunk_hit": 1.0,      # PDF 专项
    #   "pdf_page_accuracy": 0.8,
    #   "pdf_table_accuracy": None,
    #   "pdf_ocr_quality": None,
    #   "pdf_chart_understanding": None,
    # }

    # 评测过程中的中间推理（LLM-as-Judge 的思维链）
    eval_trace: dict = Field(default_factory=dict)


# =====================================================================
# 评测数据集
# =====================================================================

class EvalDataset(BaseModel):
    """完整黄金评测数据集"""
    name: str = "未命名数据集"
    description: str = ""
    version: str = "1.0"
    samples: List[EvalSample] = Field(default_factory=list)

    @classmethod
    def from_json(cls, path: str | Path) -> "EvalDataset":
        """从 JSON 文件加载数据集"""
        path = Path(path)
        if not path.exists():
            raise FileNotFoundError(f"数据集文件不存在: {path}")
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return cls(**data)

    def to_json(self, path: str | Path):
        """保存数据集到 JSON 文件"""
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(
                self.model_dump(),
                f,
                ensure_ascii=False,
                indent=2,
            )

    def filter_by_type(
        self,
        eval_type: Literal["text", "table", "chart", "ocr", "mixed"],
    ) -> "EvalDataset":
        """按评测类型过滤样本"""
        filtered = [s for s in self.samples if s.eval_type == eval_type]
        return EvalDataset(
            name=f"{self.name}[{eval_type}]",
            description=self.description,
            samples=filtered,
        )

    def __len__(self) -> int:
        return len(self.samples)
