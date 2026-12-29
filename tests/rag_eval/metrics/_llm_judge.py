"""
LLM-as-Judge 底层调用模块

统一封装评测所用的 LLM 调用，复用项目现有的 grader_llm 配置。
提供重试、超时、错误兜底机制。
"""
from __future__ import annotations

import asyncio
import logging
from typing import Optional

logger = logging.getLogger(__name__)

# LLM 调用超时（秒）
JUDGE_TIMEOUT = 30
# 失败重试次数
MAX_RETRIES = 2

# ---- 全局 Judge LLM 实例（延迟初始化）-------------------------------
_judge_client = None


def _get_judge_client():
    """延迟初始化 Judge LLM（使用项目 grader_llm 配置）"""
    global _judge_client
    if _judge_client is not None:
        return _judge_client

    try:
        from configs.settings import settings
        conf = settings.grader_llm

        from openai import AsyncOpenAI
        _judge_client = AsyncOpenAI(
            api_key=conf["api_key"],
            base_url=conf.get("base_url"),
            timeout=JUDGE_TIMEOUT,
        )
        logger.info(f"[LLM Judge] 初始化完成: model={conf.get('model_id')}")
        return _judge_client

    except Exception as e:
        logger.error(f"[LLM Judge] 初始化失败: {e}")
        raise


async def call_judge(prompt: str, model: Optional[str] = None) -> str:
    """
    调用 Judge LLM，返回文本响应。

    Args:
        prompt: 评测提示词（已包含评分要求）
        model:  可选，覆盖默认 grader_llm 模型

    Returns:
        LLM 响应文本
    """
    from configs.settings import settings
    conf = settings.grader_llm
    model_id = model or conf.get("model_id", "")

    client = _get_judge_client()

    for attempt in range(MAX_RETRIES + 1):
        try:
            response = await client.chat.completions.create(
                model=model_id,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "你是一个客观、严格的 RAG 系统评测专家。"
                            "请严格按照要求格式回复，不要添加多余内容。"
                        )
                    },
                    {"role": "user", "content": prompt},
                ],
                temperature=0.0,     # 评测需要确定性输出
                max_tokens=512,
            )
            return response.choices[0].message.content.strip()

        except asyncio.TimeoutError:
            logger.warning(f"[LLM Judge] 超时 (attempt {attempt + 1}/{MAX_RETRIES + 1})")
            if attempt == MAX_RETRIES:
                return "【评测超时，无法获取结果】"

        except Exception as e:
            logger.warning(f"[LLM Judge] 调用失败 (attempt {attempt + 1}): {e}")
            if attempt == MAX_RETRIES:
                return f"【评测失败: {str(e)[:100]}】"
            await asyncio.sleep(1.0 * (attempt + 1))  # 指数退避

    return "【评测失败】"
