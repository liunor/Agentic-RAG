# tests/test_amap_services_direct.py
import os
import time
# 导入你定义的工具对象
from server.tools.mcp_tools import (
    walking_plan_api,
    distance_api,
    around_search_api,
    static_map_api
)


def test_service(tool_obj, args, tool_name):
    """
    直接调用工具对象进行服务层测试
    """
    print("\n" + "=" * 60)
    print(f"🚀 正在直接测试 API 服务: 【{tool_name}】")
    print("=" * 60)

    try:
        start_time = time.time()

        # ⚡ 核心修复点：LangChain 的 Tool 必须使用 .invoke()
        # 注意：invoke 接收的是一个字典，不需要 ** 解包
        result = tool_obj.invoke(args)

        end_time = time.time()

        print(f"⏱️ 响应耗时: {end_time - start_time:.2f} 秒")
        print(f"📄 返回结果:\n{result}")

        # 基础校验
        if "失败" in result or "异常" in result or "错误" in result:
            print(f"\n❌ {tool_name} 服务返回了业务错误。")
        else:
            print(f"\n✅ {tool_name} 服务连通性测试通过！")

    except Exception as e:
        print(f"\n💥 调用过程崩溃: {type(e).__name__} - {str(e)}")


if __name__ == "__main__":
    # 校验环境
    if not os.getenv("AMAP_API_KEY"):
        print("❌ 错误：未在环境变量中找到 AMAP_API_KEY")
    else:
        print("开始高德 API 独立服务测试...")

        # # 1. 测试步行规划
        # test_service(
        #     walking_plan_api,
        #     {"origin": "乐山大佛", "destination": "峨眉山"},
        #     "步行规划"
        # )
        # time.sleep(1)

        # # 2. 测试距离测量
        # test_service(
        #     distance_api,
        #     {"origin": "成都市天府广场", "destination": "成都市春熙路", "type": "straight"},
        #     "距离测量"
        # )
        # time.sleep(1)
        #
        # # 3. 测试周边搜索
        # test_service(
        #     around_search_api,
        #     {"address": "峨眉山游客中心", "keyword": "美食店", "radius": 2000, "page_size": 5},
        #     "周边搜索"
        # )
        # time.sleep(1)
        #
        # # 4. 测试静态地图
        test_service(
            static_map_api,
            {"address": "金顶", "zoom": 14},
            "静态地图"
        )

        print("\n" + "=" * 60)
        print("🏁 所有 API 独立服务测试执行完毕！")