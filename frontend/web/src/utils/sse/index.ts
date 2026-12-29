/**
 * 通用 SSE（Server-Sent Events）客户端
 * 基于 fetch 流式读取：支持 Authorization 头携带令牌（浏览器原生 EventSource
 * 无法自定义请求头）、命名事件分发、空闲注释行（心跳）忽略与指数退避自动重连。
 */
import { Auth } from "@utils/auth";

export interface SSEClient {
  /** 断开连接并停止重连（幂等） */
  disconnect: () => void;
  /** 当前是否处于连接打开状态 */
  readonly connected: boolean;
}

export interface SSEClientOptions {
  /** 完整 SSE 端点 URL（http/https，也可用 /api/v1 开头的相对地址） */
  url: string;
  /** 事件回调：event 为 SSE 事件名（缺省 "message"），data 为原始载荷 */
  onEvent: (event: string, data: string, id?: string) => void;
  /** 连接状态变化回调 */
  onStatus?: (connected: boolean) => void;
  /** 不可恢复错误回调（如 401/403）：收到后停止自动重连 */
  onFatal?: (reason: string) => void;
  /** 流自然结束/不可恢复错误回调；手动 disconnect 不触发 */
  onDone?: (reason: "closed" | "error" | "fatal") => void;
  /** 访问令牌提供者；缺省取本地登录态令牌，返回空则不带 Authorization 头 */
  getToken?: () => string | null;
  /** 请求方法，默认 GET；POST 用于一次性流式问答 */
  method?: "GET" | "POST";
  /** POST 请求体（JSON 序列化） */
  body?: unknown;
  /** 是否在流结束后自动重连，默认 true；一次性问答应显式关闭 */
  reconnect?: boolean;
}

/** ws(s):// 基址转 http(s)://：SSE 走普通 HTTP，复用同一环境变量配置 */
export function httpEndpoint(endpoint: string): string {
  return endpoint.replace(/^ws/, "http");
}

const RECONNECT_BASE_DELAY = 2000;
const RECONNECT_MAX_DELAY = 30000;

export function createSSEClient(options: SSEClientOptions): SSEClient {
  let controller: AbortController | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let stopped = false;
  let open = false;
  let lastEventId: string | null = null;

  const setConnected = (value: boolean) => {
    if (open !== value) {
      open = value;
      options.onStatus?.(value);
    }
  };

  async function connect() {
    if (stopped) return;
    controller = new AbortController();
    const token = (options.getToken ?? (() => Auth.getAccessToken()))();
    const method = options.method ?? "GET";
    const headers: Record<string, string> = { Accept: "text/event-stream" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const init: RequestInit = { method, headers, signal: controller.signal };
    if (method === "POST" && options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    try {
      const url = new URL(options.url, window.location.origin);
      if (method === "GET" && lastEventId !== null) {
        url.searchParams.set("after", lastEventId);
      }
      const res = await fetch(url.toString(), init);
      // 令牌无效/无权限：重连也不会成功，交由上层处理（对齐原 WS 4001 语义）
      if (res.status === 401 || res.status === 403) {
        setConnected(false);
        options.onFatal?.(`认证失败(${res.status})`);
        options.onDone?.("fatal");
        return;
      }
      if (!res.ok || !res.body) {
        if (options.reconnect !== false) {
          setConnected(false);
          scheduleReconnect();
          return;
        }
        // SSE 端点在开流前可能返回普通 JSON 业务错误（未配置/无资料/并发冲突）
        let message = `SSE 连接失败(${res.status})`;
        try {
          const payload = (await res.json()) as { msg?: string; detail?: string };
          message = payload.msg || payload.detail || message;
        } catch {
          // 非 JSON 错误体：保留状态码提示
        }
        options.onFatal?.(message);
        options.onDone?.("error");
        return;
      }
      attempt = 0;
      setConnected(true);
      await consume(res.body);
      setConnected(false);
      if (stopped) return;
      if (options.reconnect === false) {
        options.onDone?.("closed");
        return;
      }
      scheduleReconnect(); // 服务端正常关流：继续重连
    } catch (err) {
      setConnected(false);
      if (stopped || (err instanceof DOMException && err.name === "AbortError")) return;
      if (options.reconnect === false) {
        options.onDone?.("error");
        return;
      }
      scheduleReconnect();
    }
  }

  /** 消费响应流：按空行分帧交由 dispatch 解析 */
  async function consume(body: ReadableStream<Uint8Array>) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index: number;
      while ((index = buffer.indexOf("\n\n")) >= 0) {
        dispatch(buffer.slice(0, index));
        buffer = buffer.slice(index + 2);
      }
    }
  }

  /** 解析单帧：`:` 开头为注释行（服务端心跳保活）直接忽略 */
  function dispatch(frame: string) {
    let event = "message";
    let id: string | undefined;
    const dataLines: string[] = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("id:")) id = line.slice(3).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    if (dataLines.length > 0) {
      if (id !== undefined) lastEventId = id;
      options.onEvent(event, dataLines.join("\n"), id);
    }
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return;
    const delay = Math.min(RECONNECT_BASE_DELAY * Math.pow(1.5, attempt), RECONNECT_MAX_DELAY);
    attempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  connect();

  return {
    disconnect() {
      stopped = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      controller?.abort();
      controller = null;
      setConnected(false);
    },
    get connected() {
      return open;
    },
  };
}
