import chromadb
from configs.settings import settings

# ⚡ 核心修复：直接引用 settings 中的路径逻辑，确保与 memory.py 完全一致
path = str(settings.BASE_DIR / "storage" / "mem0_chroma")
collection_name = "shiliu_long_term_memory"

print(f"🔍 正在连接验证路径: {path}")

try:
    # 初始化客户端
    client = chromadb.PersistentClient(path=path)

    # 获取集合
    collection = client.get_collection(collection_name)
    results = collection.get()

    print(f"✅ 成功连接集合: {collection_name}")
    print(f"📊 当前总记忆条数: {len(results['ids'])}")
    print("-" * 30)

    for i in range(len(results['ids'])):
        print(f"【记忆 ID】: {results['ids'][i]}")
        print(f"【记忆内容】: {results['documents'][i]}")
        print(f"【元数据】: {results['metadatas'][i]}")
        print("-" * 30)

except Exception as e:
    print(f"❌ 读取失败！")
    print(f"可能原因 1：路径下确实还没有生成数据（需先进行一次对话触发 memory.add）")
    print(f"可能原因 2：集合名称 '{collection_name}' 与 memory.py 中定义的不符")
    print(f"错误详情: {e}")