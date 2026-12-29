import { computed, ref } from "vue";

export interface Leaf {
  id: string;
  title: string;
  source: string;
  text: string;
  embed: string[];
  llm: string[];
  dense?: number;
  sparse?: number;
  rrf?: number;
  cosine?: number;
}
export interface Candidate {
  content: string;
  node: string;
  source: string;
  kind: string;
  selected: boolean;
  method: string;
  similarity: number;
  density: number;
  alpha: number;
  beta: number;
  score: number;
}
export interface FoldGroup {
  parent: string;
  leaves: Leaf[];
  candidates: Candidate[];
  reason: string;
  summary?: string;
  threshold?: number;
  folded?: boolean;
  keep?: boolean;
}
interface TraceEvent {
  query: string;
  stage: string;
  task?: number;
  round?: number;
  groups?: FoldGroup[];
  score?: number;
  band?: string;
  removed?: number;
  mean?: number;
  variance?: number;
  low?: number;
  high?: number;
  penalty?: number;
  reason?: string;
  context?: string;
  entities?: string[];
  items?: {
    id?: string;
    task?: number;
    text?: string;
    content?: string;
    source?: string;
    entity?: string;
    score?: number;
    node?: string;
    type: string;
  }[];
}
interface Sample {
  question: string;
  actual_answer: string;
  scores: Record<string, number | null>;
  fact_trace?: {
    anchors?: string[];
    context_hit?: string[];
    answer_hit?: string[];
    retrieval_retention?: number;
    answer_retention?: number;
  };
}
interface Report {
  meta: { dataset_name: string; eval_time: string };
  samples: Sample[];
}
interface Run {
  question: string;
  answer: string;
  events: TraceEvent[];
  elapsed: number;
  traced: boolean;
  sessionId?: string;
  historical?: boolean;
}
interface RegulationSession {
  session_id: string;
  title: string;
  message_count?: number;
  updated_time?: string;
}
interface RegulationMessage {
  role: string;
  content: string;
  trace?: TraceEvent[];
  elapsed_ms?: number;
}

export const report = ref<Report>();
export const runs = ref<Run[]>([]);
export const selected = ref(0);
export const current = computed(() => runs.value[selected.value]);
export const pending = ref(false);
export const bands: Record<string, string> = { high: "高", ambiguous: "模糊", low: "低" };

export const sessions = ref<RegulationSession[]>([]);
export const sessionId = ref("");

export function percent(value?: number | null) {
  return typeof value === "number" ? (100 * value).toFixed(1) + "%" : "待评测";
}

function authHeaders(json = false): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = localStorage.getItem("access_token");
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: { ...authHeaders(!!init.body), ...(init.headers ?? {}) },
  });
  if (response.status === 401) throw new Error("登录已失效，请重新登录");
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.detail || payload?.msg || "请求失败");
  if (payload?.code !== 0) throw new Error(payload?.msg || "请求失败");
  return payload.data as T;
}

/** 读取制度检索会话列表，过程页与制度检索共用这一份数据。 */
export async function refreshSessions(): Promise<void> {
  if (typeof fetch === "undefined") return;
  try {
    sessions.value = await api<RegulationSession[]>("/knowledge/regulation-search/sessions");
  } catch {
    // 未登录或后端暂不可用时保持现状
  }
}

async function createSession(title: string): Promise<string> {
  const created = await api<RegulationSession>("/knowledge/regulation-search/sessions", {
    method: "POST",
    body: JSON.stringify({ title }),
  });
  sessionId.value = created.session_id;
  await refreshSessions();
  return created.session_id;
}

/** 打开历史会话，直接读取已保存的回答和过程，不重新检索。 */
export async function loadSession(id: string): Promise<void> {
  const detail = await api<{ title: string; messages: RegulationMessage[] }>(
    `/knowledge/regulation-search/sessions/${encodeURIComponent(id)}`
  );
  sessionId.value = id;
  const messages = detail.messages ?? [];
  let aiIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "assistant" && messages[i]?.content) {
      aiIndex = i;
      break;
    }
  }
  if (aiIndex < 0) return;
  const assistant = messages[aiIndex];
  const user = aiIndex > 0 ? messages[aiIndex - 1] : undefined;
  const question = user?.content || detail.title || "历史提问";
  const existing = runs.value.findIndex(
    (run) => run.question === question && run.answer === assistant.content
  );
  if (existing >= 0) {
    selected.value = existing;
    return;
  }
  runs.value.unshift({
    question,
    answer: assistant.content,
    events: assistant.trace ?? [],
    traced: Array.isArray(assistant.trace) && assistant.trace.length > 0,
    elapsed: assistant.elapsed_ms ?? 0,
    sessionId: id,
    historical: true,
  });
  selected.value = 0;
}

/**
 * 向制度检索会话提问：会写入会话历史，同时接收后端回传的 patent_trace 事件。
 * targetSessionId 为空时新建一个会话。
 */
export async function ask(question: string, targetSessionId = sessionId.value) {
  if (pending.value || !question.trim()) return { sessionId: targetSessionId };
  pending.value = true;
  const start = performance.now();
  try {
    const sid = targetSessionId || (await createSession(`演示 · ${question.trim().slice(0, 30)}`));
    const response = await fetch(
      `/api/v1/knowledge/regulation-search/sessions/${encodeURIComponent(sid)}/messages/stream`,
      {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({ question, request_id: crypto.randomUUID() }),
      }
    );
    if (response.status === 401) throw new Error("登录已失效，请重新登录");
    if (!response.ok || !response.body) throw new Error("问答服务不可用，请检查 FastAPI 和 Redis");

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "",
      answer = "",
      eventName = "",
      events: TraceEvent[] | undefined;
    while (true) {
      const { value, done } = await reader.read();
      buffer += value ?? "";
      const lines = buffer.split("\n");
      buffer = done ? "" : (lines.pop() ?? "");
      for (const raw of lines) {
        const line = raw.trim();
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
          continue;
        }
        if (!line.startsWith("data:")) continue;
        const payload = JSON.parse(line.slice(5));
        if (eventName === "patent_trace") events = payload.events ?? events;
        else if (eventName === "delta") answer = payload.text ?? answer;
        else if (eventName === "final") {
          answer = payload.message?.content ?? answer;
          events = payload.message?.trace ?? events;
        } else if (eventName === "error") {
          throw new Error(payload.message || "问答失败");
        }
      }
      if (done) break;
    }
    if (!answer) throw new Error("未收到最终回答，请检查后端日志");
    runs.value.unshift({
      question,
      answer,
      events: events ?? [],
      traced: Array.isArray(events) && events.length > 0,
      elapsed: Math.round(performance.now() - start),
      sessionId: sid,
    });
    selected.value = 0;
    sessionId.value = sid;
    await refreshSessions();
    return { sessionId: sid };
  } finally {
    pending.value = false;
  }
}

export async function loadReport(file: File) {
  // run_eval.py 保存完整 EvalDataset，save_json 则输出精简报告。
  const data: Report & { name?: string } = JSON.parse(await file.text());
  if (!data?.meta && typeof data?.name === "string" && Array.isArray(data.samples)) {
    data.meta = { dataset_name: data.name, eval_time: "" };
    data.samples = data.samples.map(
      (
        s: Sample & {
          eval_trace?: { fact_retention?: Sample["fact_trace"] };
        }
      ) => ({
        question: s.question,
        actual_answer: s.actual_answer,
        scores: s.scores,
        fact_trace: s.eval_trace?.fact_retention,
      })
    );
  }
  if (
    typeof data?.meta?.dataset_name !== "string" ||
    !Array.isArray(data.samples) ||
    !data.samples.every(
      (s) =>
        typeof s?.question === "string" &&
        s.scores &&
        (!s.fact_trace?.anchors?.length ||
          [s.fact_trace.anchors, s.fact_trace.answer_hit, s.fact_trace.context_hit].every(
            (a) => Array.isArray(a) && a.every((v) => typeof v === "string")
          ))
    )
  ) {
    throw new Error("请选择评测器导出的 JSON 详细报告");
  }
  report.value = data;
}
