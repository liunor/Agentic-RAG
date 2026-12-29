"""仅在显式启用的演示请求中收集事件，子任务和 to_thread 共享本次列表。"""
from contextvars import ContextVar

current_trace: ContextVar[list | None] = ContextVar("patent_trace", default=None)


def record(stage: str, query: str, **fields):
    events = current_trace.get()
    if events is not None:
        events.append({"stage": stage, "query": query, **fields})


def number_evidence(result: str, task_id, evidence: list) -> str:
    """仅标注已通过预算、实际进入当前子任务结果的完整证据。"""
    events = current_trace.get()
    if not events or not isinstance(result, str) or not result:
        return result
    final = next((e for e in reversed(events) if e["stage"] == "final"
                  and e.get("task") == task_id and e.get("context") == result), None)
    if not final:
        return result

    prefixes = {"section_summary": "S", "key_fact": "F", "supplement": "C"}
    offset = 0
    parts = []
    for item in final["items"]:
        text = item["text"]
        start = result.find(text, offset)
        if not text or start < 0:
            break  # 截断的尾部不能作为完整证据引用
        prefix = prefixes.get(item["type"], "E")
        index = 1 + sum(e["id"].startswith(prefix) for e in evidence)
        label = f"{prefix}{index}"
        parts.extend([result[offset:start], f"[{label}] ", text])
        offset = start + len(text)
        evidence.append({**item, "id": label, "task": task_id})
    return "".join(parts) + result[offset:]
