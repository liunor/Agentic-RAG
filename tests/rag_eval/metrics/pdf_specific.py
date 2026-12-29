"""
PDF 专项评测指标

针对 PDF RAG 链路的额外质量检测，超出通用 RAG 评测的范畴：

┌─────────────────────────┬────────────────────────────────────────────────┐
│ 指标                     │ 含义                                            │
├─────────────────────────┼────────────────────────────────────────────────┤
│ chunk_hit_rate          │ 检索命中率：召回 chunk 中，有多少来自预期文档？   │
│ page_accuracy           │ 页码准确率：召回 chunk 的页码与预期页码匹配率？  │
│ table_accuracy          │ 表格解析准确率：表格内容是否正确提取？           │
│ ocr_quality             │ OCR 质量：识别文字是否有漏字/错字？              │
│ chart_understanding     │ 图表理解质量：图表描述是否准确捕获关键信息？     │
└─────────────────────────┴────────────────────────────────────────────────┘

这些指标配合通用指标，能精确定位 PDF 链路中的具体瓶颈：
  page_accuracy 低   → Layer 2 结构还原有问题（页码元数据丢失）
  ocr_quality 低     → Layer 1 OCR 引擎识别率不足（需调 DPI 或换引擎）
  table_accuracy 低  → Layer 3 表格切分逻辑有误
  chart_understanding 低 → 视觉模型描述能力不足，需换更强多模态模型
"""
from __future__ import annotations

import asyncio
import difflib
import logging
from typing import Dict, List, Optional, Tuple

from tests.rag_eval.schema import EvalSample
from tests.rag_eval.metrics._llm_judge import call_judge

logger = logging.getLogger(__name__)


# =====================================================================
# 1. Chunk 命中率（检索是否从正确文档召回）
# =====================================================================

def compute_chunk_hit_rate(sample: EvalSample) -> Tuple[float, dict]:
    """
    计算 chunk 命中率（不需要 LLM，纯元数据对比）。

    判断逻辑：
    - 如果 expected_doc 有设置：检查召回 chunk 的 file_name 是否匹配
    - 否则：检查是否有任何 chunk 被召回（只要有就算命中）

    Returns:
        (score, trace)
    """
    retrieved = sample.retrieved_chunks
    expected_doc = sample.expected_doc

    if not retrieved:
        return 0.0, {"reason": "未召回任何 chunk"}

    if not expected_doc:
        return 1.0, {"reason": "未设置 expected_doc，默认命中"}

    hit_count = 0
    details = []

    for chunk in retrieved:
        meta = chunk.get("metadata", {})
        file_name = meta.get("file_name", "")
        is_hit = expected_doc.lower() in file_name.lower() or file_name.lower() in expected_doc.lower()
        details.append({
            "chunk_file": file_name,
            "expected_doc": expected_doc,
            "hit": is_hit,
        })
        if is_hit:
            hit_count += 1

    score = hit_count / len(retrieved)
    return round(score, 4), {
        "expected_doc": expected_doc,
        "total_retrieved": len(retrieved),
        "hit_count": hit_count,
        "details": details,
    }


# =====================================================================
# 2. 页码准确率（召回的 chunk 是否来自正确页码）
# =====================================================================

def compute_page_accuracy(sample: EvalSample) -> Tuple[float, dict]:
    """
    计算页码准确率（不需要 LLM，纯元数据对比）。

    逻辑：
    - 检查实际召回的 chunk 中，至少有一个来自 expected_pages 的页码
    - 精确率版本：有多少比例的 expected_pages 被覆盖到

    Returns:
        (score, trace)
    """
    retrieved = sample.retrieved_chunks
    expected_pages = sample.expected_pages

    if not expected_pages:
        return 1.0, {"reason": "未设置 expected_pages，默认满分"}
    if not retrieved:
        return 0.0, {"reason": "未召回任何 chunk"}

    # 收集实际召回的页码
    retrieved_pages = set()
    for chunk in retrieved:
        meta = chunk.get("metadata", {})
        page_num = meta.get("page_num")
        if page_num is not None:
            retrieved_pages.add(int(page_num))

    # 计算覆盖率：expected_pages 中有多少被召回覆盖
    expected_set = set(expected_pages)
    covered = expected_set & retrieved_pages
    score = len(covered) / len(expected_set)

    return round(score, 4), {
        "expected_pages": sorted(expected_pages),
        "retrieved_pages": sorted(retrieved_pages),
        "covered_pages": sorted(covered),
        "missing_pages": sorted(expected_set - retrieved_pages),
    }


# =====================================================================
# 3. 表格解析准确率（仅对 eval_type="table" 的样本评测）
# =====================================================================

async def compute_table_accuracy(sample: EvalSample) -> Tuple[Optional[float], dict]:
    """
    评测表格解析准确率（LLM-as-Judge）。

    - 从召回 chunk 中找 chunk_type="table" 的片段
    - 与 ground_truth（标准答案/标准表格内容）对比
    - LLM 判断关键数据是否被正确提取

    Returns:
        (score or None, trace) — 非表格类样本返回 None
    """
    if sample.eval_type != "table":
        return None, {"reason": "非表格类评测，跳过"}

    retrieved = sample.retrieved_chunks
    table_chunks = [
        c for c in retrieved
        if c.get("metadata", {}).get("chunk_type") == "table"
    ]

    if not table_chunks:
        return 0.0, {
            "reason": "未召回任何表格 chunk",
            "hint": "检查 Layer 3 table_chunker 或 search_pdf 时是否传入 chunk_type='table'",
        }

    # 取得分最高的表格 chunk
    best_table = max(table_chunks, key=lambda c: c.get("score", 0))
    table_text = best_table.get("text", "")
    ground_truth = sample.ground_truth

    score, reason = await _judge_table_accuracy(
        question=sample.question,
        table_text=table_text,
        ground_truth=ground_truth,
    )

    return score, {
        "evaluated_table_chunk_id": best_table.get("chunk_id", ""),
        "table_preview": table_text[:300] + "...",
        "score": score,
        "reason": reason,
    }


async def _judge_table_accuracy(
    question: str,
    table_text: str,
    ground_truth: str,
) -> Tuple[float, str]:
    """让 LLM 评估表格内容与标准答案的一致性"""
    prompt = f"""你是一个严格的表格解析质量评审官。

【用户问题】
{question}

【RAG 系统召回的表格内容】
{table_text[:800]}

【标准参考答案（包含关键数据）】
{ground_truth[:500]}

请评估：召回的表格是否正确解析了回答问题所需的关键数据？

评分标准（0-10分）：
- 10分：所有关键数据（数字、字段名、行列关系）都正确提取
- 7-9分：大部分数据正确，少量字段缺失或格式问题
- 4-6分：核心数据有提取，但有明显错误或严重缺失
- 1-3分：表格结构混乱，关键数据基本无法使用
- 0分：完全未提取到相关表格内容

请用以下格式回复：
得分：X
主要问题：（如果有，描述关键数据错误或缺失）
理由：（一句话总结）"""

    response = await call_judge(prompt)
    import re
    score_match = re.search(r'得分[：:]\s*(\d+(?:\.\d+)?)', response)
    score = float(score_match.group(1)) / 10.0 if score_match else 0.5
    return min(score, 1.0), response.strip()


# =====================================================================
# 4. OCR 质量（仅对 eval_type="ocr" 的样本评测）
# =====================================================================

def compute_ocr_quality(sample: EvalSample) -> Tuple[Optional[float], dict]:
    """
    计算 OCR 质量得分（字符级对比，不需要 LLM）。

    - 将最相关的召回 chunk 文本与 ground_truth 做字符串相似度对比
    - 用 difflib.SequenceMatcher（适合中文字符级比较）
    - 检测漏字率 = 1 - 相似度

    Returns:
        (score or None, trace)
    """
    if sample.eval_type != "ocr":
        return None, {"reason": "非 OCR 类评测，跳过"}

    retrieved = sample.retrieved_chunks
    if not retrieved:
        return 0.0, {"reason": "未召回任何 chunk"}

    ground_truth = sample.ground_truth.replace(" ", "").replace("\n", "")
    best_score = 0.0
    best_chunk_text = ""

    for chunk in retrieved:
        chunk_text = chunk.get("text", "").replace(" ", "").replace("\n", "")
        if not chunk_text:
            continue
        # 字符级 SequenceMatcher
        ratio = difflib.SequenceMatcher(None, ground_truth, chunk_text).ratio()
        if ratio > best_score:
            best_score = ratio
            best_chunk_text = chunk_text

    # 计算漏字率（用于可读性报告）
    char_coverage = best_score  # ratio 接近于字符级覆盖率

    # 找出漏掉的关键字符片段（diff 分析）
    missing_segments = _find_missing_segments(ground_truth, best_chunk_text)

    return round(char_coverage, 4), {
        "char_similarity": char_coverage,
        "missing_segments_sample": missing_segments[:5],
        "ocr_漏字率": f"{(1 - char_coverage):.1%}",
    }


def _find_missing_segments(reference: str, ocr_text: str, min_len: int = 3) -> List[str]:
    """找出 OCR 文本中相对于参考文本缺失的片段"""
    matcher = difflib.SequenceMatcher(None, reference, ocr_text)
    missing = []
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op in ("delete", "replace") and (i2 - i1) >= min_len:
            missing.append(reference[i1:i2])
    return missing


# =====================================================================
# 5. 图表理解质量（仅对 eval_type="chart" 的样本评测）
# =====================================================================

async def compute_chart_understanding(sample: EvalSample) -> Tuple[Optional[float], dict]:
    """
    评测图表理解质量（LLM-as-Judge）。

    - 从召回 chunk 中找 chunk_type="image_summary" 的片段
    - 让 LLM 对比视觉描述与标准答案，判断关键信息是否被正确理解

    Returns:
        (score or None, trace)
    """
    if sample.eval_type != "chart":
        return None, {"reason": "非图表类评测，跳过"}

    retrieved = sample.retrieved_chunks
    image_chunks = [
        c for c in retrieved
        if c.get("metadata", {}).get("chunk_type") == "image_summary"
    ]

    if not image_chunks:
        return 0.0, {
            "reason": "未召回任何图表 chunk",
            "hint": "检查 Layer 1 vision_extractor 是否配置，或 search_pdf 传入 chunk_type='image_summary'",
        }

    best_image = max(image_chunks, key=lambda c: c.get("score", 0))
    chart_description = best_image.get("text", "")
    ground_truth = sample.ground_truth

    score, reason = await _judge_chart_understanding(
        question=sample.question,
        chart_description=chart_description,
        ground_truth=ground_truth,
    )

    return score, {
        "evaluated_image_chunk_id": best_image.get("chunk_id", ""),
        "chart_description_preview": chart_description[:300] + "...",
        "score": score,
        "reason": reason,
    }


async def _judge_chart_understanding(
    question: str,
    chart_description: str,
    ground_truth: str,
) -> Tuple[float, str]:
    """让 LLM 评估图表描述质量"""
    prompt = f"""你是一个严格的图表理解质量评审官。

【用户问题】
{question}

【RAG 系统对图表的描述（由视觉模型生成）】
{chart_description[:800]}

【标准参考信息（图表应包含的关键内容）】
{ground_truth[:500]}

请评估：图表描述是否准确捕获了回答问题所需的关键信息？

评分标准（0-10分）：
- 10分：关键数据（趋势、数值、标签、结论）全部正确描述
- 7-9分：主要信息正确，少量细节遗漏
- 4-6分：描述部分正确，但遗漏了重要数据点或趋势判断有误
- 1-3分：描述与图表关系很弱，关键信息基本未捕获
- 0分：完全未理解图表，或图表未被识别

请用以下格式回复：
得分：X
遗漏的关键信息：（如果有）
理由：（一句话总结）"""

    response = await call_judge(prompt)
    import re
    score_match = re.search(r'得分[：:]\s*(\d+(?:\.\d+)?)', response)
    score = float(score_match.group(1)) / 10.0 if score_match else 0.5
    return min(score, 1.0), response.strip()


# =====================================================================
# 批量计算所有 PDF 专项指标
# =====================================================================

async def compute_all_pdf_metrics(sample: EvalSample) -> Dict[str, object]:
    """
    计算一条样本的所有 PDF 专项指标并返回结果字典。
    """
    chunk_hit, chunk_hit_trace = compute_chunk_hit_rate(sample)
    page_acc, page_trace = compute_page_accuracy(sample)

    table_acc, table_trace = await compute_table_accuracy(sample)
    ocr_qual, ocr_trace = compute_ocr_quality(sample)
    chart_und, chart_trace = await compute_chart_understanding(sample)

    return {
        "scores": {
            "pdf_chunk_hit_rate": chunk_hit,
            "pdf_page_accuracy": page_acc,
            "pdf_table_accuracy": table_acc,
            "pdf_ocr_quality": ocr_qual,
            "pdf_chart_understanding": chart_und,
        },
        "traces": {
            "chunk_hit": chunk_hit_trace,
            "page_accuracy": page_trace,
            "table_accuracy": table_trace,
            "ocr_quality": ocr_trace,
            "chart_understanding": chart_trace,
        },
    }
