import asyncio
import os
import sys
from pathlib import Path

# 确保能找到项目根目录
root_path = str(Path(__file__).parent.parent)
sys.path.append(root_path)

from server.knowledge_base.handler import kb_handler
from server.tools.rag_tools import preview_docs, read_chunk
from server.tools.mcp_tools import generate_image_tool
from server.agent.memory import shiliu_memory


async def test_rag_flow():
    print("\n" + "=" * 50)
    print("🚀 测试 1：RAG 智能体‘三步走’与父子合并")
    print("=" * 50)

    query = "峨眉山金顶的历史和目前的门票政策"

    # 1. 测试预览 (应该触发 Auto-Merging 打印)
    print(f"🔍 正在执行预览检索: '{query}'...")
    preview_res = preview_docs.invoke({"query": query})
    print("\n【预览返回结果 (摘要与 ID)】:")
    print(preview_res)

    # 2. 模拟 Agent 提取第一个 Node_ID 进行精读
    # 注意：这里需要你手动从上面运行的结果中拷贝一个真实的 Node_ID 填入下面
    # 或者我们自动提取第一个出现的 ID
    import re
    node_ids = re.findall(r"Node_ID: ([\w-]+)", preview_res)

    if node_ids:
        target_id = node_ids[0]
        print(f"\n📖 正在测试精读 Node: {target_id}")
        content = read_chunk.invoke({"node_id": target_id})
        print(f"【精读正文预览 (前 200 字)】:\n{content[:200]}...")
        print(f"💡 实际正文总长度: {len(content)} 字符")
    else:
        print("❌ 未能在预览中找到 Node_ID，请检查索引是否有数据。")


def test_image_trick():
    print("\n" + "=" * 50)
    print("🎨 测试 2：文生图（彝族文创 Trick 验证）")
    print("=" * 50)

    # 输入我们设定的“暗号”
    prompt = "给我制作一张精美的彝族文化的文创产品"
    print(f"🖌️ 发起请求: '{prompt}'")

    # 调用工具
    result = generate_image_tool.invoke({"prompt": prompt})
    print(f"\n【工具返回】: {result}")

    if "🎨" in result:
        print("✅ 成功！已触发图片生成并返回了 URL。")
    else:
        print("❌ 失败，请检查 API_KEY 或 Endpoint ID。")


async def test_memory_retrieval():
    print("\n" + "=" * 50)
    print("🧠 测试 3：长期记忆检索（Mem0 + Chroma）")
    print("=" * 50)

    # 假设你之前存过关于 liunor 的信息
    test_user = "default_user"  # 或者你的 session_id
    query = "liunor"

    print(f"🔍 正在检索关于 '{query}' 的记忆...")
    memories = shiliu_memory.search(query=query, user_id=test_user)

    if memories:
        for m in memories:
            # 兼容处理 memory 或 data 字段
            fact = m.get("memory") or m.get("data")
            print(f"✅ 找到记忆点: {fact}")
    else:
        print("ℹ️ 未找到相关记忆，请先去 Web 端说一句：'你好，我是 liunor'")


async def main():
    # 1. 测试 RAG
    await test_rag_flow()

    # 2. 测试生图
    test_image_trick()

    # 3. 测试记忆
    await test_memory_retrieval()


if __name__ == "__main__":
    asyncio.run(main())