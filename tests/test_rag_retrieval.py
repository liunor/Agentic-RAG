# tests/test_rag_retrieval.py
import asyncio
from server.knowledge_base.handler import kb_handler


def test_emei_retrieval():
    print("正在启动峨眉山知识库 RAG 检索测试...")

    # 1. 模拟用户关于“美食”的问题
    query = "峨眉山美食街在哪里？有什么招牌菜推荐吗？"
    print(f"用户提问: {query}")

    try:
        # 2. 调用带重排的检索逻辑
        # top_k=10 是向量初筛数量，rerank_top_n=3 是重排后的精选数量
        print("正在进行向量检索 + LLM 重排...")
        nodes = kb_handler.retrieve_with_rerank(query, top_k=10, rerank_top_n=3)

        if not nodes:
            print("未能在知识库中找到相关内容，请检查数据是否入库成功。")
            return

        print(f"\n成功检索到 {len(nodes)} 个高匹配片段：")
        for i, node_with_score in enumerate(nodes):
            node = node_with_score.node
            score = node_with_score.score

            print(f"--- [结果 {i + 1}] (得分: {score:.4f}) ---")
            print(f"Node ID: {node.node_id}")
            # 打印片段内容预览
            print(f"内容预览: {node.get_content()[:200]}...")
            # 打印元数据，检查之前 Ingestion 提取的标题
            print(f"元数据标题: {node.metadata.get('document_title', '无标题')}")
            print("-" * 30)

    except Exception as e:
        print(f"检索流程崩溃: {e}")


if __name__ == "__main__":
    test_emei_retrieval()