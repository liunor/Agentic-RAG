import threading
from server.patent_trace import current_trace, number_evidence, record
from typing import Dict
from langchain_core.prompts import ChatPromptTemplate

from configs.settings import settings
from configs.prompt_loader import get_prompt
from server.agent.memory import shiliu_memory
from server.agent.state import AgentState, TaskPlan
from server.agent.llm_factory import get_summarizer_llm


def save_memory_background(query, final_answer, session_id):
    try:
        shiliu_memory.add(
            f"用户的个人特质/偏好(必须中文记录): {query}",
            user_id=session_id or "shiliu_master",
        )
        print("[Synthesizer Background] 长期特质记忆已更新！")
    except Exception as e:
        print(f"[Synthesizer Background] Mem0 存储再次异常: {e}")

# =====================================================================
# 统筹生成器核心逻辑
# =====================================================================
async def synthesizer_node(state: AgentState) -> dict:
    """
    ⚡ 已优化：
    1. 使用单例 LLM（llm_factory），消除重复初始化
    2. 使用缓存 Prompt（prompt_loader），消除重复磁盘 I/O
    """
    print("\n[Synthesizer] 统筹生成器启动，开始撰写最终回复...")

    session_id = state.get("session_id", "default_user")
    query = state.get("user_query", "")
    is_chat_only = state.get("is_chat_only", False)
    tasks: Dict[int, TaskPlan] = state.get("tasks", {})

    # ==== 读取历史记忆 ====
    messages = state.get("messages", [])
    history_msgs = messages[:-1] if len(messages) > 0 else []

    history_str = "\n".join([f"{'用户' if m['role'] == 'user' else '石榴智策'}: {m['content']}" for m in history_msgs])
    if not history_str:
        history_str = "无"

    history_str = history_str.replace("{", "{{").replace("}", "}}")
    long_term_profile = state.get("long_term_profile", {})

    persona = long_term_profile.get("summary", "无")
    recalled_memories = long_term_profile.get("past_context", "无")

    full_profile_str = f"【核心偏好】:\n{persona}\n\n【相关的往事联想】:\n{recalled_memories}"

    # ==== 拼装所有特工的执行结果 ====
    # RAG 子图已经把 H_facts/来源写入 task.result，外层不再重复读取
    # RagInternalState（两者是不同状态空间）。
    context_parts = []
    evidence = []

    if not is_chat_only and tasks:
        sorted_tasks = sorted(tasks.items(), key=lambda x: x[1].get("step", 999))
        for task_id, task in sorted_tasks:
            desc = task.get("description", "")
            res = task.get("result", "未获取到有效结果")
            if current_trace.get() is not None:
                res = number_evidence(res, task_id, evidence)
            agent_name = task.get("agent", "未知特工")
            context_parts.append(f"[{agent_name} 的调查结果 (任务: {desc})]:\n{res}")

    context_str = "\n\n".join(context_parts) if context_parts else "无后台检索数据。"
    context_str = context_str.replace("{", "{{").replace("}", "}}")

    # ==== 构建 Prompt（使用缓存，0 磁盘 I/O）====
    system_prompt_template = get_prompt("synthesizer")

    system_prompt = system_prompt_template.format(
        short_term_history=history_str,
        long_term_profile=full_profile_str,
        context=context_str
    )

    if current_trace.get() is not None:
        record("generation", query, items=evidence, context="\n\n".join(context_parts))
        if evidence:
            system_prompt += (
                "\n引用检索证据时，在对应陈述后标出该证据已有的方括号编号，尤其是数字、时间和条件。"
                "每条引用单独标注。没有直接依据时不要标注，禁止编造编号。"
            )

    prompt = ChatPromptTemplate.from_messages([
        ("system", system_prompt),
        ("human", "【用户的最新输入】\n{query}")
    ])

    llm = get_summarizer_llm()

    # ==== 生成最终回答 ====
    try:
        print("\n[Synthesizer] 正在流式生成最终回复：")
        print("=" * 60)

        final_answer = ""
        async for chunk in llm.astream(prompt.format_messages(query=query)):
            if chunk.content:
                print(chunk.content, end="", flush=True)
                final_answer += chunk.content

        print("\n" + "=" * 60)
        print("[Synthesizer] 流式回复生成完毕！")

        if not state.get("disable_memory_write", False):
            threading.Thread(target=save_memory_background, args=(query, final_answer, session_id)).start()

        output = {
            "final_answer": final_answer,
            "messages": [{"role": "assistant", "content": final_answer}]
        }
        if state.get("disable_memory_write", False):
            output["generation_messages"] = [{"role": m.type, "content": m.content} for m in prompt.format_messages(query=query)]
        return output

    except Exception as e:
        print(f"\n[Synthesizer] 生成异常: {e}")
        fallback_ans = "抱歉，我在整理导览信息时脑子短路了一下，能麻烦您再问一次吗？"
        return {
            "final_answer": fallback_ans,
            "messages": [{"role": "assistant", "content": fallback_ans}]
        }
