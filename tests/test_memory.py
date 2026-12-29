from server.agent.memory import shiliu_memory

session_id = "cli_local_tester"  # 对应 main.py 中的固定 ID

print("🚀 [Memory] 正在调取长期记忆中心...")
# 1. 获取该用户的所有记忆
memories = shiliu_memory.get_all(user_id=session_id)

print(f"\n--- 发现 {len(memories)} 条记忆条目 ---")

for i, m in enumerate(memories):
    # ⚡ 修复核心：判断 m 的类型
    if isinstance(m, dict):
        # 如果是字典，尝试获取可能的键
        content = m.get("memory") or m.get("data") or m.get("text") or str(m)
    else:
        # 如果直接是字符串，直接打印
        content = str(m)

    print(f"[{i}] {content}")