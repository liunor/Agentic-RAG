import os
import json
from server.agent.nodes.mcp_agent import mcp_agent_node
from configs.settings import settings


def test_mcp_real_call(city: str = "乐山", expect_success: bool = True):
    """
    通用化测试函数，支持测试成功/失败场景（天气+旅游建议）
    :param city: 待查询城市名
    :param expect_success: 是否预期调用成功
    """
    print("\n" + "=" * 60)
    print(f"测试场景：查询【{city}】的天气+旅游建议（预期{'成功' if expect_success else '失败'}）")
    print("=" * 60)

    # 1. 环境变量校验（必选）
    if not os.getenv("QWEATHER_API_KEY"):
        print("❌ 错误：未在环境变量/.env中找到 QWEATHER_API_KEY")
        return

    # 2. 构造模拟的 AgentState（贴合真实业务）
    state = {
        "user_query": f"{city}现在天气怎么样？适合旅游吗？",
        "enable_web_search": True,
        "tasks": {
            1: {
                "step": 1,
                "agent": "mcp_agent",
                "description": f"查询{city}的实时天气，并获取相关的旅游生活建议。",
                "args": {"city": city},
                "status": "running",
                "depends_on": [],
                "result": None
            }
        }
    }

    # 3. 调用 MCP Agent 节点
    print(f"🎬 开始执行任务：{state['tasks'][1]['description']}")
    try:
        output = mcp_agent_node(state)

        # 4. 层级安全校验（避免 KeyError）
        if not isinstance(output, dict) or "tasks" not in output:
            print("\n❌ 错误：节点返回格式异常，未包含 'tasks' 字段")
            print(f"返回内容：{output}")
            return

        updated_tasks = output["tasks"]
        if 1 not in updated_tasks:
            print("\n❌ 错误：节点未返回任务1的更新结果")
            return

        # 5. 解析任务结果
        task_result = updated_tasks[1]
        print("\n" + "-" * 30 + " 执行结果 " + "-" * 30)
        print(f"任务状态: {task_result.get('status', '未知')}")
        print(f"任务结果:\n{task_result.get('result', '无结果')}")

        # 6. 结果断言（分成功/失败场景）
        if expect_success:
            # 成功场景：校验核心字段
            if (task_result.get("status") == "done"
                and "温度" in task_result.get("result", "")
                and "出行建议" in task_result.get("result", "")):
                print("\n✅ 测试通过：成功调用API并返回完整的天气+旅游建议！")
            else:
                print("\n❌ 测试失败：任务状态为done，但未包含预期的天气/建议信息")
        else:
            # 失败场景：校验是否返回错误提示
            if (task_result.get("status") == "done"
                and ("抱歉" in task_result.get("result", "")
                     or "失败" in task_result.get("result", "")
                     or "无法识别" in task_result.get("result", ""))):
                print("\n✅ 测试通过：异常场景返回预期的错误提示！")
            else:
                print("\n❌ 测试失败：异常场景未返回预期的错误信息")

    except Exception as e:
        print(f"\n💥 测试崩溃: {type(e).__name__} - {str(e)}")
        # 可选：打印异常堆栈，便于调试
        # import traceback
        # traceback.print_exc()


def test_mcp_astronomy(city: str = "乐山", date: str = None, expect_success: bool = True):
    """
    新增：测试日出日落/月相查询功能
    :param city: 待查询城市名
    :param date: 查询日期（YYYYMMDD），默认今天
    :param expect_success: 是否预期调用成功
    """
    print("\n" + "=" * 60)
    test_date = date if date else "今日"
    print(f"测试场景：查询【{city}】{test_date}的日出日落+月相（预期{'成功' if expect_success else '失败'}）")
    print("=" * 60)

    # 1. 环境变量校验（必选）
    if not os.getenv("QWEATHER_API_KEY"):
        print("❌ 错误：未在环境变量/.env中找到 QWEATHER_API_KEY")
        return

    # 2. 构造模拟的 AgentState（贴合真实业务）
    state = {
        "user_query": f"{city}{test_date}的日出日落时间是多少？月相怎么样？",
        "enable_web_search": True,
        "tasks": {
            1: {
                "step": 1,
                "agent": "mcp_agent",
                "description": f"查询{city}{test_date}的日出日落、月升月落及月相信息。",
                "args": {"city": city, "date": date},  # 传递日期参数
                "status": "running",
                "depends_on": [],
                "result": None
            }
        }
    }

    # 3. 调用 MCP Agent 节点
    print(f"🎬 开始执行任务：{state['tasks'][1]['description']}")
    try:
        output = mcp_agent_node(state)

        # 4. 层级安全校验（避免 KeyError）
        if not isinstance(output, dict) or "tasks" not in output:
            print("\n❌ 错误：节点返回格式异常，未包含 'tasks' 字段")
            print(f"返回内容：{output}")
            return

        updated_tasks = output["tasks"]
        if 1 not in updated_tasks:
            print("\n❌ 错误：节点未返回任务1的更新结果")
            return

        # 5. 解析任务结果
        task_result = updated_tasks[1]
        print("\n" + "-" * 30 + " 执行结果 " + "-" * 30)
        print(f"任务状态: {task_result.get('status', '未知')}")
        print(f"任务结果:\n{task_result.get('result', '无结果')}")

        # 6. 结果断言（分成功/失败场景）
        if expect_success:
            # 成功场景：校验核心天文字段
            if (task_result.get("status") == "done"
                and "日出" in task_result.get("result", "")
                and "日落" in task_result.get("result", "")
                and "月相" in task_result.get("result", "")):
                print("\n✅ 测试通过：成功调用API并返回完整的日出日落+月相信息！")
            else:
                print("\n❌ 测试失败：任务状态为done，但未包含预期的天文信息")
        else:
            # 失败场景：校验是否返回错误提示
            if (task_result.get("status") == "done"
                and ("抱歉" in task_result.get("result", "")
                     or "失败" in task_result.get("result", "")
                     or "无法识别" in task_result.get("result", ""))):
                print("\n✅ 测试通过：异常场景返回预期的错误提示！")
            else:
                print("\n❌ 测试失败：异常场景未返回预期的错误信息")

    except Exception as e:
        print(f"\n💥 测试崩溃: {type(e).__name__} - {str(e)}")
        # 可选：打印异常堆栈，便于调试
        # import traceback
        # traceback.print_exc()


if __name__ == "__main__":
    # 测试1：正常场景（乐山 - 天气+旅游建议）
    test_mcp_real_call(city="乐山", expect_success=True)

    # 测试2：异常场景（不存在的城市 - 天气+旅游建议）
    test_mcp_real_call(city="不存在的城市123", expect_success=False)

    # 测试3：正常场景（乐山 - 今日日出日落+月相）
    test_mcp_astronomy(city="乐山", date=None, expect_success=True)

    # 测试4：异常场景（不存在的城市 - 日出日落）
    test_mcp_astronomy(city="不存在的城市123", date=None, expect_success=False)

    # 测试5：指定日期场景（乐山 - 2025年1月1日）
    test_mcp_astronomy(city="乐山", date="20250101", expect_success=True)

    # 可选：测试6（API密钥无效场景，需临时修改.env的Key）
    # os.environ["QWEATHER_API_KEY"] = "invalid_key"
    # test_mcp_real_call(city="乐山", expect_success=False)
    # test_mcp_astronomy(city="乐山", expect_success=False)