# test_planner.py
import json
from server.agent.nodes.planner import planner_node


def test_single_query(query: str, enable_web_search: bool = True):
    """
    模拟单个用户查询的规划过程
    """
    print(f"\n" + "=" * 50)
    print(f"🚀 测试用户输入: {query}")
    print(f"🌐 联网状态: {'开启' if enable_web_search else '关闭'}")
    print("=" * 50)

    # 1. 模拟初始 State
    state = {
        "user_query": query,
        "enable_web_search": enable_web_search,
        "short_term_history": [
            {"role": "user", "content": "我想去峨眉山"},
            {"role": "assistant", "content": "欢迎来到峨眉山！"}
        ],
        "long_term_profile": {
            "name": "liunor",
            "preference": "喜欢深度人文旅游，讨厌人挤人"
        },
        "tasks": {}
    }

    # 2. 调用 Planner 节点
    result = planner_node(state)

    # 3. 打印规划结果
    print("\n" + "-" * 20 + " 规划输出 " + "-" * 20)
    print(f"是否为纯闲聊: {result.get('is_chat_only')}")

    tasks = result.get("tasks", {})
    if not tasks:
        print("提示：任务列表为空。")
    else:
        for step_id, task in tasks.items():
            print(f"\n[步骤 {step_id}]")
            print(f"执行专家: {task['agent']}")
            print(f"任务描述: {task['description']}")
            print(f"提取参数: {task['args']}")
            print(f"依赖关系: {task['depends_on']}")

if __name__ == "__main__":
    # 测试案例 1：复杂连环问题（测试任务拆解和依赖）
    test_single_query("我今天晚上从乐山市中区出发去峨眉山，帮我想一下今晚上的穿搭，然后我晚上入住峨眉山，今天我需要穿厚衣服吗？明天早上5点从报国寺徒步去山顶，我需要几个小时能到达，我的步伐是每小时2km，我朋友每小时1.8km我和我朋友能在晚上8点看日落吗？")

    # 测试案例 2：硬指标查询（测试 sql_agent 分配）
    # test_single_query("万佛顶海拔多少？门票多少钱？")

    # 测试案例 3：纯闲聊（测试 is_chat_only）
    # test_single_query("你好呀，今天心情不错。")

    # 测试案例 4：关闭联网（测试工具屏蔽）
    # test_single_query("最近有什么关于峨眉山的新闻吗？", enable_web_search=False)