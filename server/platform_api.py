"""HTTP compatibility layer for the migrated knowledge web pages."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Form, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from configs.settings import BASE_DIR, settings
from server.patent_trace import current_trace

router = APIRouter()
DB_PATH = BASE_DIR / "storage" / "platform.sqlite3"
CONFIG_PATH = BASE_DIR / "storage" / "platform_knowledge_config.json"
DEFAULT_CONFIG: dict[str, Any] = {
    "knowledge.top_k": 5,
    "knowledge.max_chars": 1200,
    "knowledge.overlap_ratio": 0.15,
    "knowledge.dedup_threshold": 0.9,
    "knowledge.rerank_enabled": True,
    "knowledge.customer_names": [],
    "knowledge.record_chunk_enabled": False,
    "knowledge.dynamic_chunk_enabled": False,
    "knowledge.bare_hash_enabled": False,
    "knowledge.evidence_dedup_enabled": False,
    "knowledge.evidence_diversity_enabled": False,
    "knowledge.evidence_structure_diversity_enabled": False,
    "knowledge.rewrite_supplemental_recall_enabled": False,
}


def _db() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute(
        "CREATE TABLE IF NOT EXISTS regulation_sessions ("
        "session_id TEXT PRIMARY KEY, title TEXT NOT NULL, created_time TEXT NOT NULL, "
        "updated_time TEXT NOT NULL, messages TEXT NOT NULL DEFAULT '[]')"
    )
    return connection


def _envelope(data: Any = None, message: str = "ok") -> dict[str, Any]:
    # 前端 ResultEnum.SUCCESS = 0，且成功提示读取 msg 字段。
    return {"code": 0, "msg": message, "data": data}


def issue_token(username: str) -> str:
    expiry = int(time.time()) + 86400
    subject = base64.urlsafe_b64encode(username.encode()).decode().rstrip("=")
    nonce = secrets.token_urlsafe(12)
    payload = f"{expiry}.{subject}.{nonce}"
    secret = os.getenv("PLATFORM_SECRET_KEY") or os.getenv("PLATFORM_PASSWORD", "").encode().hex()
    signature = hmac.new(secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"


def verify_token(token: str) -> bool:
    try:
        expiry_text, subject, nonce, signature = token.split(".", 3)
        payload = f"{expiry_text}.{subject}.{nonce}"
        secret = os.getenv("PLATFORM_SECRET_KEY") or os.getenv("PLATFORM_PASSWORD", "").encode().hex()
        expected = hmac.new(secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
        return int(expiry_text) > int(time.time()) and hmac.compare_digest(signature, expected)
    except (ValueError, TypeError):
        return False


def _read_config() -> dict[str, Any]:
    if CONFIG_PATH.exists():
        try:
            stored = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                return {**DEFAULT_CONFIG, **stored}
        except (OSError, json.JSONDecodeError):
            pass
    return dict(DEFAULT_CONFIG)


def _write_config(config: dict[str, Any]) -> None:
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = CONFIG_PATH.with_suffix(".tmp")
    temporary.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(CONFIG_PATH)


def _model_info() -> dict[str, Any]:
    llm = settings.llm
    embed = settings.embed
    return {
        "active_model": {
            "source": "env",
            "name": llm.get("model_id", ""),
            "model_id": llm.get("model_id", ""),
            "base_url": llm.get("base_url", ""),
            "llm_model": llm.get("model_id", ""),
        },
        "embedding": {
            "model": embed.get("model_id", ""),
            "base_url": embed.get("base_url", ""),
            "dimensions": None,
            "configured": bool(settings.aliyun_API_KEY),
        },
        "rerank": {"model": settings.reranker_llm.get("model_id", ""), "configured": bool(settings.aliyun_API_KEY)},
    }


def _model_endpoint(base_url: str, path: str) -> str:
    return f"{base_url.rstrip('/')}/{path.lstrip('/')}"


async def _connectivity_test(kind: str) -> dict[str, Any]:
    info = _model_info()
    timeout = httpx.Timeout(20.0, connect=8.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            if kind == "embedding":
                conf = settings.embed
                response = await client.post(
                    _model_endpoint(conf["base_url"], "embeddings"),
                    headers={"Authorization": f"Bearer {settings.aliyun_API_KEY}"},
                    json={"model": conf["model_id"], "input": ["连接测试"]},
                )
                response.raise_for_status()
                payload = response.json()
                vector = payload["data"][0]["embedding"]
                return {"ok": True, "dimension": len(vector)}
            if kind == "rerank":
                conf = settings.reranker_llm
                response = await client.post(
                    _model_endpoint(conf["base_url"], "rerank"),
                    headers={"Authorization": f"Bearer {conf['api_key']}"},
                    json={"model": conf["model_id"], "query": "连接测试", "documents": ["测试文本一", "测试文本二"], "top_n": 2},
                )
                response.raise_for_status()
                payload = response.json()
                return {"ok": True, "reranked": len(payload.get("results", []))}
            conf = settings.llm
            response = await client.post(
                _model_endpoint(conf["base_url"], "chat/completions"),
                headers={"Authorization": f"Bearer {conf['api_key']}"},
                json={"model": conf["model_id"], "messages": [{"role": "user", "content": "只回复 OK"}], "max_tokens": 8},
            )
            response.raise_for_status()
            return {"ok": True}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:500]}


class ConfigUpdate(BaseModel):
    configs: dict[str, Any]


class SessionCreate(BaseModel):
    title: str | None = None


class StreamRequest(BaseModel):
    question: str
    request_id: str
    show_thinking: bool = False


@router.get("/system/auth/captcha/get")
async def captcha_get() -> dict[str, Any]:
    return _envelope({"enable": False, "key": "", "img_base": "", "piece_base": ""})


@router.post("/system/auth/login")
async def login(username: str = Form(...), password: str = Form(...), remember: bool = Form(False)) -> dict[str, Any]:
    expected_user = os.getenv("PLATFORM_USERNAME", "admin")
    expected_password = os.getenv("PLATFORM_PASSWORD", "")
    if not expected_password or username != expected_user or not secrets.compare_digest(password, expected_password):
        raise HTTPException(status_code=401, detail="账号或密码错误；请在项目 .env 中设置 PLATFORM_USERNAME 和 PLATFORM_PASSWORD")
    token = issue_token(username)
    return _envelope({"access_token": token, "refresh_token": token, "token_type": "bearer", "expires_in": 86400})


@router.post("/system/auth/logout")
async def logout() -> dict[str, Any]:
    return _envelope(None)


@router.post("/system/auth/token/refresh")
async def refresh_token(request: Request) -> dict[str, Any]:
    token = str((await request.json()) or "")
    if not verify_token(token):
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    return _envelope({"access_token": issue_token("admin"), "refresh_token": issue_token("admin"), "token_type": "bearer", "expires_in": 86400})


@router.get("/system/user/current/info")
async def current_user_info() -> dict[str, Any]:
    menus = [
        {"id": 100, "name": "知识库", "title": "知识库", "type": 1, "icon": "ri:book-open-line", "order": 1, "route_name": "Knowledge", "route_path": "/knowledge", "component_path": "/index/index", "always_show": True, "children": [
            {"id": 101, "parent_id": 100, "name": "制度检索", "title": "制度检索", "type": 2, "icon": "ri:file-search-line", "order": 1, "permission": "module_knowledge:regulation_search:view", "route_name": "KnowledgeRegulationSearch", "route_path": "regulation-search", "component_path": "module_knowledge/regulation_search/index", "keep_alive": True},
            {"id": 102, "parent_id": 100, "name": "配置中心", "title": "配置中心", "type": 2, "icon": "ri:tools-line", "order": 2, "permission": "module_knowledge:config:view", "route_name": "KnowledgeConfig", "route_path": "config", "component_path": "module_knowledge/config/index", "keep_alive": True},
            {"id": 103, "parent_id": 100, "name": "指标总览", "title": "指标总览", "type": 2, "icon": "ri:line-chart-line", "order": 3, "permission": "module_knowledge:patent_dashboard:view", "route_name": "KnowledgePatentDashboard", "route_path": "patent-dashboard", "component_path": "module_knowledge/patent_dashboard/index", "keep_alive": True},
            {"id": 104, "parent_id": 100, "name": "单次问答过程", "title": "单次问答过程", "type": 2, "icon": "ri:mind-map", "order": 4, "permission": "module_knowledge:patent_trace:view", "route_name": "KnowledgePatentTrace", "route_path": "patent-trace", "component_path": "module_knowledge/patent_trace/index", "keep_alive": True},
        ]},
    ]
    return _envelope({"id": 1, "username": "admin", "nickname": "本地管理员", "avatar": "", "is_superuser": True, "roles": [{"id": 1, "code": "R_SUPER_ADMIN", "name": "R_SUPER_ADMIN", "menus": menus}], "menus": menus})


@router.get("/system/param/info")
async def initial_system_params() -> dict[str, Any]:
    return _envelope([
        {"id": 1, "config_name": "站点名称", "config_key": "sys_name", "config_value": "石榴智策", "config_type": False, "status": 1},
    ])


@router.get("/system/versions/published")
async def published_versions() -> dict[str, Any]:
    return _envelope([])


@router.get("/knowledge/config/get")
async def knowledge_config_get() -> dict[str, Any]:
    return _envelope({"configs": _read_config(), **_model_info()})


@router.post("/knowledge/config/update")
async def knowledge_config_update(body: ConfigUpdate) -> dict[str, Any]:
    config = _read_config()
    allowed = set(DEFAULT_CONFIG)
    for key, value in body.configs.items():
        if key in allowed:
            config[key] = value
    _write_config(config)
    return _envelope({"configs": config, **_model_info()})


@router.post("/knowledge/config/test-embedding")
async def test_embedding() -> dict[str, Any]:
    return _envelope(await _connectivity_test("embedding"))


@router.post("/knowledge/config/test-rerank")
async def test_rerank() -> dict[str, Any]:
    return _envelope(await _connectivity_test("rerank"))


@router.post("/knowledge/config/test-llm")
async def test_llm() -> dict[str, Any]:
    return _envelope(await _connectivity_test("llm"))


def _session_dict(row: sqlite3.Row) -> dict[str, Any]:
    messages = json.loads(row["messages"] or "[]")
    return {"session_id": row["session_id"], "title": row["title"], "kb_id": 1, "message_count": len(messages), "created_time": row["created_time"], "updated_time": row["updated_time"]}


@router.get("/knowledge/regulation-search/status")
async def regulation_status() -> dict[str, Any]:
    data_path = BASE_DIR / "data"
    material_count = sum(1 for p in data_path.rglob("*") if p.is_file() and p.suffix.lower() in {".md", ".txt", ".pdf", ".docx", ".doc"}) if data_path.exists() else 0
    index_path = BASE_DIR / "storage" / "chroma_db"
    ready = material_count > 0 and index_path.exists()
    return _envelope({"configured": True, "ready": ready, "kb_id": 1, "kb_name": "石榴知识库", "material_count": material_count, "reason": "ready" if ready else "no_materials"})


@router.get("/knowledge/regulation-search/sessions")
async def regulation_sessions() -> dict[str, Any]:
    with _db() as conn:
        rows = conn.execute("SELECT * FROM regulation_sessions ORDER BY updated_time DESC").fetchall()
    return _envelope([_session_dict(row) for row in rows])


@router.post("/knowledge/regulation-search/sessions")
async def create_regulation_session(body: SessionCreate) -> dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    session_id = secrets.token_urlsafe(12)
    title = (body.title or "新建制度检索").strip()[:100]
    with _db() as conn:
        conn.execute("INSERT INTO regulation_sessions(session_id,title,created_time,updated_time,messages) VALUES(?,?,?,?,?)", (session_id, title, now, now, "[]"))
        row = conn.execute("SELECT * FROM regulation_sessions WHERE session_id=?", (session_id,)).fetchone()
    return _envelope(_session_dict(row))


@router.get("/knowledge/regulation-search/sessions/{session_id}")
async def get_regulation_session(session_id: str) -> dict[str, Any]:
    with _db() as conn:
        row = conn.execute("SELECT * FROM regulation_sessions WHERE session_id=?", (session_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="会话不存在")
    return _envelope({**_session_dict(row), "messages": json.loads(row["messages"] or "[]")})


@router.delete("/knowledge/regulation-search/sessions/{session_id}")
async def delete_regulation_session(session_id: str) -> dict[str, Any]:
    with _db() as conn:
        conn.execute("DELETE FROM regulation_sessions WHERE session_id=?", (session_id,))
    return _envelope(None)


async def _agent_answer(request: Request, question: str, session_id: str) -> str:
    agent_app = request.app.state.agent_app
    state = {"session_id": session_id, "user_query": question, "enable_web_search": False, "messages": [{"role": "user", "content": question}], "long_term_profile": {"summary": "无核心偏好记录", "past_context": "无相关历史背景"}, "tasks": {}}
    config = {"configurable": {"thread_id": session_id}}
    answer = ""
    async for event in agent_app.astream_events(state, config=config, version="v2"):
        if event.get("event") == "on_chain_end" and event.get("name") == "synthesizer":
            output = event.get("data", {}).get("output", {})
            if isinstance(output, dict):
                answer = str(output.get("final_answer") or "")
    if not answer:
        raise RuntimeError("模型没有返回最终回答")
    return answer


@router.post("/knowledge/regulation-search/sessions/{session_id}/messages/stream")
async def regulation_stream(session_id: str, body: StreamRequest, request: Request) -> StreamingResponse:
    with _db() as conn:
        row = conn.execute("SELECT * FROM regulation_sessions WHERE session_id=?", (session_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="会话不存在")

    async def events():
        now = datetime.now(timezone.utc).isoformat()
        user_message = {"id": secrets.token_hex(8), "role": "user", "content": body.question, "status": "completed", "citations": [], "attachments": [], "degraded": False, "created_time": now}
        yield "event: status\ndata: " + json.dumps({"stage": "retrieving", "detail": "正在连接石榴知识检索"}, ensure_ascii=False) + "\n\n"
        trace_events: list[dict[str, Any]] = []
        elapsed_ms = 0
        try:
            trace_token = current_trace.set(trace_events)
            started = time.perf_counter()
            try:
                answer = await _agent_answer(request, body.question, session_id)
                elapsed_ms = int((time.perf_counter() - started) * 1000)
            finally:
                current_trace.reset(trace_token)
            assistant_message = {"id": secrets.token_hex(8), "role": "assistant", "content": answer, "status": "completed", "citations": [], "attachments": [], "degraded": False, "created_time": datetime.now(timezone.utc).isoformat(), "elapsed_ms": elapsed_ms, "trace": trace_events}
            yield "event: delta\ndata: " + json.dumps({"text": answer}, ensure_ascii=False) + "\n\n"
            if trace_events:
                yield "event: patent_trace\ndata: " + json.dumps({"events": trace_events}, ensure_ascii=False) + "\n\n"
            messages = json.loads(row["messages"] or "[]") + [user_message, assistant_message]
            updated = datetime.now(timezone.utc).isoformat()
            title = row["title"]
            if title == "新建制度检索":
                title = body.question[:40]
            with _db() as conn:
                conn.execute("UPDATE regulation_sessions SET title=?,updated_time=?,messages=? WHERE session_id=?", (title, updated, json.dumps(messages, ensure_ascii=False), session_id))
                latest = conn.execute("SELECT * FROM regulation_sessions WHERE session_id=?", (session_id,)).fetchone()
            yield "event: final\ndata: " + json.dumps({"message": assistant_message, "session": _session_dict(latest)}, ensure_ascii=False) + "\n\n"
        except Exception as exc:
            error = {"message": str(exc)[:500]}
            yield "event: error\ndata: " + json.dumps(error, ensure_ascii=False) + "\n\n"
        yield "event: done\ndata: {}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/knowledge/regulation-search/sessions/{session_id}/stop")
async def stop_regulation_session(session_id: str) -> dict[str, Any]:
    return _envelope({"stopped": False}, "当前请求不支持服务端取消")


@router.post("/knowledge/qa/ask")
async def knowledge_ask(body: dict[str, Any], request: Request) -> dict[str, Any]:
    question = str(body.get("question") or "").strip()
    if not question:
        raise HTTPException(status_code=422, detail="问题不能为空")
    answer = await _agent_answer(request, question, f"qa-{secrets.token_hex(8)}")
    return _envelope({"answer": answer, "degraded": False, "citations": [], "hits": [], "selected": [], "retrieval_query": question, "rewrite_applied": False})
