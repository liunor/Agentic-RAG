import chromadb
from configs.settings import settings


def peek_into_chroma():
    conf = settings.chroma_config
    # 连接到你本地持久化的路径
    client = chromadb.PersistentClient(path=conf['absolute_path'])

    # 获取集合
    collection = client.get_collection(conf['collection_name'])

    print(f"📦 向量集合名称: {collection.name}")
    print(f"🔢 存储的孙子节点总数: {collection.count()}")

    # 随机查看前 2 条数据
    peek_data = collection.peek(limit=2)
    print("\n--- 抽取样本数据 ---")
    for i in range(len(peek_data['ids'])):
        print(f"ID: {peek_data['ids'][i]}")
        # print(f"向量预览: {peek_data['embeddings'][i][:5]}...") # 打印向量会很长，通常看 ID 和元数据
        print(f"元数据预览: {peek_data['metadatas'][i]}")
        print("-" * 20)


if __name__ == "__main__":
    peek_into_chroma()