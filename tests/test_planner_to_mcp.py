# tests/test_planner_to_mcp.py
import json
from server.agent.nodes.planner import planner_node
from server.agent.nodes.mcp_agent import mcp_agent_node


def test_weather_flow():
    print("\n" + "=" * 50)
    print("启动 [Planner -> MCP Agent] 联调测试")
    print("=" * 50)

    # ==== 1. 模拟用户提问 ====
    query = "峨眉山现在天气怎么样？只查天气就行。"
    print(f"👤 用户提问: {query}\n")

    state = {
        "user_query": query,
        "enable_web_search": True,
        "short_term_history": [],
        "long_term_profile": {},
        "tasks": {}
    }

    # ==== 2. Planner 节点执行 (规划阶段) ====
    print("[阶段一] Planner 开始规划...")
    planner_result = planner_node(state)

    # 将 Planner 的规划结果更新到全局 State 中
    state.update(planner_result)

    tasks = state.get("tasks", {})
    if not tasks:
        print("Planner 没有生成任何任务！")
        return

    # ==== 3. 模拟 Task Fetcher (调度阶段) ====
    print("\n⚙️ [阶段二] 模拟调度器分发任务...")
    for t_id, task in tasks.items():
        if task["agent"] == "mcp_agent" and task["status"] == "pending":
            # ⚡ 核心动作：将待办任务标记为“执行中”，MCP 特工才会接单
            task["status"] = "running"
            print(f"   => 成功将任务 [{t_id}] 派发给 mcp_agent (状态变为 running)")

    # ==== 4. MCP Agent 节点执行 (干活阶段) ====
    print("\n[阶段三] MCP Agent 开始干活...")
    mcp_result = mcp_agent_node(state)

    # ==== 5. 验证最终结果 ====
    print("\n" + "=" * 20 + " 🎯 最终交付结果 " + "=" * 20)
    updated_tasks = mcp_result.get("tasks", {})
    for t_id, t in updated_tasks.items():
        print(f"任务 [{t_id}] 最终状态: {t['status']}")
        print(f"任务 [{t_id}] 执行报告:\n{t['result']}")
        print("-" * 40)


if __name__ == "__main__":
    test_weather_flow()