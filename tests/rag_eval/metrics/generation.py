"""
第二层评测 — 生成质量指标

两个核心指标：
┌─────────────────────┬──────────────────────────────────────────────────────┐
│ 指标                 │ 含义                                                  │
├─────────────────────┼──────────────────────────────────────────────────────┤
│ faithfulness        │ 忠实度：模型回答的每个声明，是否有召回上下文支撑？      │
│                     │ = 有上下文支撑的声明数 / 答案中的总声明数               │
│                     │ 衡量"有没有脑补/编造"                                  │
├─────────────────────┼──────────────────────────────────────────────────────┤
│ answer_relevancy    │ 答案相关性：答案有没有真正回答用户问题？                │
│                     │ 用"反向问题生成"：从答案生成 N 个问题，                 │
│                     │ 与原问题的语义相似度 → 越高说明答案越切题               │
│                     │ 衡量"有没有答到点子上"                                 │
└─────────────────────┴──────────────────────────────────────────────────────┘

联合诊断：
  faithfulness 高 + relevancy 低 → 召回的上下文不包含回答问题所需信息（检索问题）
  faithfulness 低 + relevancy 高 → 模型有时会脑补，约束不够强（Prompt/模型问题）
  两者都低                       → 系统整体质量差，需全面排查
"""
from __future__ import annotations

import asyncio
import logging
import re
from typing import List, Tuple

from tests.rag_eval.schema import EvalSample
from tests.rag_eval.metrics._llm_judge import call_judge

logger = logging.getLogger(__name__)


# =====================================================================
# Faithfulness（忠实度）
# =====================================================================

async def compute_faithfulness(sample: EvalSample) -> Tuple[float, dict]:
    """
    计算单条样本的忠实度。

    算法（RAGAS 论文同款思路）：
    1. 让 LLM 从实际回答中提取所有原子声明（Atomic Claims）
    2. 对每个声明，让 LLM 判断是否在召回上下文中有明确依据
    3. faithfulness = 有依据的声明数 / 总声明数

    Returns:
        (score, trace) — score ∈ [0, 1]
    """
    answer = sample.actual_answer
    retrieved_chunks = sample.retrieved_chunks

    if not answer.strip():
        return 0.0, {"reason": "实际回答为空"}

    context = _build_context_text(retrieved_chunks)

    # ---- Step 1: 提取原子声明 ---------------------------------------
    claims = await _extract_atomic_claims(answer)
    if not claims:
        return 1.0, {"reason": "答案未包含可验证的具体声明（可能是拒答或过于笼统）"}

    # ---- Step 2: 逐声明验证 -----------------------------------------
    verification_tasks = [
        _verify_claim(claim=c, context=context)
        for c in claims
    ]
    results = await asyncio.gather(*verification_tasks, return_exceptions=True)

    supported_count = 0
    claim_details = []

    for i, result in enumerate(results):
        claim = claims[i]
        if isinstance(result, Exception):
            logger.warning(f"声明验证失败: {result}")
            claim_details.append({"claim": claim, "supported": False, "reason": str(result)})
        else:
            supported, reason = result
            claim_details.append({"claim": claim, "supported": supported, "reason": reason})
            if supported:
                supported_count += 1

    score = supported_count / len(claims)
    trace = {
        "total_claims": len(claims),
        "supported_count": supported_count,
        "claim_details": claim_details,
    }
    return round(score, 4), trace


async def _extract_atomic_claims(answer: str) -> List[str]:
    """从回答中提取原子声明（每条不可再拆分的事实陈述）"""
    prompt = f"""请从以下回答中提取所有原子声明（atomic claims）。

【回答内容】
{answer}

要求：
- 每条声明必须是一个独立的、不可再拆分的具体事实陈述
- 不要包含主观判断、意见或建议
- 如果有数字、日期、人名、地名等，必须保留
- 每条声明单独一行，以"- "开头
- 如果回答没有具体事实声明（比如拒绝回答），返回"无"

请直接输出声明列表："""

    response = await call_judge(prompt)

    if "无" in response and len(response.strip()) < 10:
        return []

    claims = []
    for line in response.strip().split("\n"):
        line = line.strip()
        if line.startswith("- "):
            claim = line[2:].strip()
            if claim and len(claim) > 5:
                claims.append(claim)

    return claims[:15]  # 最多取 15 条，避免过长


async def _verify_claim(claim: str, context: str) -> Tuple[bool, str]:
    """判断一条声明是否有召回上下文支撑"""
    prompt = f"""你是一个严格的事实核查专家。

【召回上下文（RAG 系统找到的参考资料）】
{context[:2000]}

【待核查的声明】
{claim}

请判断：这条声明是否完全基于上述召回上下文中的明确信息？
要求极为严格：
- 如果上下文中有明确的文字或数据支撑此声明 → 有依据
- 如果需要推断、联想或上下文中没有直接信息 → 无依据（编造）

请用以下格式回复：
结论：有依据 / 无依据（编造）
理由：（一句话）"""

    response = await call_judge(prompt)
    supported = "有依据" in response and "无依据" not in response
    return supported, response.strip()


# =====================================================================
# Answer Relevancy（答案相关性）
# =====================================================================

async def compute_answer_relevancy(sample: EvalSample) -> Tuple[float, dict]:
    """
    计算单条样本的答案相关性。

    算法（反向问题生成法）：
    1. 根据实际回答，让 LLM 生成 3-5 个该回答能回答的问题
    2. 计算这些生成问题与原始问题的字符相似度（或 LLM 打分）
    3. 均值 → 答案相关性得分

    同时用 LLM 直接评分作为补充验证。

    Returns:
        (score, trace) — score ∈ [0, 1]
    """
    question = sample.question
    answer = sample.actual_answer

    if not answer.strip():
        return 0.0, {"reason": "实际回答为空"}

    # ---- 方法 1: LLM 直接打分（0-10）-------------------------------
    direct_score, direct_reason = await _direct_relevancy_score(question, answer)

    # ---- 方法 2: 反向问题生成 + 相似度 ------------------------------
    generated_questions = await _generate_reverse_questions(answer)
    reverse_score = await _calc_question_similarity(question, generated_questions)

    # 综合得分（直接打分 70% + 反向相似度 30%）
    combined_score = direct_score * 0.7 + reverse_score * 0.3

    trace = {
        "direct_llm_score": direct_score,
        "direct_reason": direct_reason,
        "reverse_questions": generated_questions,
        "reverse_similarity_score": reverse_score,
        "combined_score": combined_score,
    }
    return round(combined_score, 4), trace


async def _direct_relevancy_score(question: str, answer: str) -> Tuple[float, str]:
    """让 LLM 直接打分（0-10），归一化为 0-1"""
    prompt = f"""你是一个严格的 RAG 答案评审官。

【用户问题】
{question}

【系统回答】
{answer}

请评估：这个回答有多切题？有多好地回答了用户的问题？

评分标准（0-10分）：
- 10分：完全回答了问题，信息完整，直接切题
- 7-9分：回答了主要问题，但有些细节缺失
- 4-6分：部分回答了问题，存在明显偏离
- 1-3分：基本没有回答问题，或严重偏题
- 0分：完全无关或拒绝回答

请用以下格式回复：
得分：X（0-10的整数）
理由：（一句话）"""

    response = await call_judge(prompt)

    score_match = re.search(r'得分[：:]\s*(\d+(?:\.\d+)?)', response)
    if score_match:
        raw_score = float(score_match.group(1))
        normalized = min(raw_score / 10.0, 1.0)
    else:
        normalized = 0.5  # 无法解析时用中间值

    return normalized, response.strip()


async def _generate_reverse_questions(answer: str) -> List[str]:
    """根据回答反向生成问题"""
    prompt = f"""请根据以下回答内容，生成 4 个不同的问题，这些问题都可以用这段回答来回答。

【回答内容】
{answer[:800]}

要求：
- 每个问题针对回答中的不同信息点
- 问题要自然、符合真实用户提问习惯
- 每个问题单独一行，以"Q: "开头

请直接输出问题："""

    response = await call_judge(prompt)
    questions = []
    for line in response.strip().split("\n"):
        line = line.strip()
        if line.startswith("Q:") or line.startswith("Q："):
            q = re.sub(r'^Q[：:]\s*', '', line).strip()
            if q and len(q) > 5:
                questions.append(q)
    return questions[:5]


async def _calc_question_similarity(
    original_question: str,
    generated_questions: List[str],
) -> float:
    """
    计算生成问题与原始问题的相似度（LLM 打分）。
    """
    if not generated_questions:
        return 0.0

    generated_str = "\n".join(f"- {q}" for q in generated_questions)

    prompt = f"""请评估以下"生成问题"与"原始问题"的语义相似程度（平均分）。

【原始问题】
{original_question}

【根据回答生成的问题】
{generated_str}

评分标准（0-10）：
- 10分：生成问题与原始问题完全等价
- 7-9分：大部分生成问题语义接近原始问题
- 4-6分：部分生成问题相关，但有明显偏差
- 1-3分：生成问题与原始问题关联性很弱

请给出平均得分：
得分：X（0-10的整数）"""

    response = await call_judge(prompt)
    score_match = re.search(r'得分[：:]\s*(\d+(?:\.\d+)?)', response)
    if score_match:
        return min(float(score_match.group(1)) / 10.0, 1.0)
    return 0.5


# =====================================================================
# 内部工具
# =====================================================================

def _build_context_text(retrieved_chunks: list, max_chars: int = 3000) -> str:
    """将召回 chunk 列表拼接为上下文字符串（限制总长度）"""
    parts = []
    total = 0
    for i, chunk in enumerate(retrieved_chunks):
        text = chunk.get("text", "")
        if total + len(text) > max_chars:
            break
        parts.append(f"[片段 {i + 1}]:\n{text}")
        total += len(text)
    return "\n\n---\n\n".join(parts) if parts else "（无召回上下文）"
