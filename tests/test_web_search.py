# test_tavily_direct.py
import os
from tavily import TavilyClient

# 1. 填入你截图中的 API Key
# 建议通过环境变量读取
TAVILY_API_KEY = os.getenv("TAVILY_API_KEY")


def test_tavily_search():
    print("🚀 正在启动 Tavily 联网搜索直连测试...")

    # 初始化客户端
    client = TavilyClient(api_key=TAVILY_API_KEY)

    # 定义测试问题
    query = "乐山大佛目前的门票价格是多少？是否有最新的优惠政策？"

    try:
        print(f"🔍 正在检索: {query}")

        # 执行搜索
        # search_depth="advanced" 会进行更深度的检索（消耗额度可能不同，建议初次测试用 "basic"）
        response = client.search(
            query=query,
            search_depth="basic",
            max_results=3,
            include_answer=True,  # 让 Tavily 直接先给出一个简单的 AI 总结答案
        )

        # 2. 输出 AI 预处理的简短回答
        if response.get("answer"):
            print(f"\n💡 AI 简答: {response['answer']}")

        # 3. 输出原始搜索结果（用于给 Agent 提供上下文）
        print("\n🌐 搜索到的参考网页：")
        for i, result in enumerate(response.get("results", [])):
            print(f"[{i + 1}] 标题: {result['title']}")
            print(f"    来源: {result['url']}")
            print(f"    内容摘要: {result['content'][:150]}...\n")

        print(f"✅ 测试完成！当前额度使用情况请查阅后台。")

    except Exception as e:
        print(f"❌ 测试失败: {str(e)}")


if __name__ == "__main__":
    test_tavily_search()
