import os
import shutil
import chromadb
from pathlib import Path
from server.db.models import SessionLocal, KnowledgeFile
from configs.settings import settings


def reset_knowledge_base():
    print("⚠️ 正在准备彻底清空知识库数据...")

    # 1. 清空 Chroma 向量库
    try:
        chroma_conf = settings.chroma_config
        client = chromadb.PersistentClient(path=chroma_conf['absolute_path'])
        # 彻底删除集合
        client.delete_collection(chroma_conf['collection_name'])
        print(f"✅ 已清空 Chroma 集合: {chroma_conf['collection_name']}")
    except Exception as e:
        print(f"ℹ️ Chroma 集合已是空或删除失败: {e}")

    # 2. 删除本地持久化图谱 (docstore)
    # 这是实现 Auto-Merging 逻辑存放“爸爸和爷爷”节点的关键目录
    docstore_dir = Path(settings.BASE_DIR) / "storage" / "docstore"
    if docstore_dir.exists():
        try:
            shutil.rmtree(docstore_dir)
            print(f"✅ 已物理删除关系图谱目录: {docstore_dir}")
        except Exception as e:
            print(f"❌ 无法删除图谱目录: {e}")

    # 3. 重置 MySQL 中的文件处理记录
    # 如果不清空这里，MySQL 会认为文件已经 SUCCESS，从而在 ingestion 阶段跳过它们
    session = SessionLocal()
    try:
        num_rows = session.query(KnowledgeFile).delete()
        session.commit()
        print(f"✅ 已清空 MySQL 户口本记录，共计 {num_rows} 条。")
    except Exception as e:
        session.rollback()
        print(f"❌ 重置 MySQL 失败: {e}")
    finally:
        session.close()

    print("\n✨ 知识库已彻底洗净！你可以重新运行 ingestion.py 进行新版加工了。")


if __name__ == "__main__":
    reset_knowledge_base()