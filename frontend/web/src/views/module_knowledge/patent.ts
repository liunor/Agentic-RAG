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
}
export const report = ref<Report>();
export const runs = ref<Run[]>([]);
export const selected = ref(0);
export const current = computed(() => runs.value[selected.value]);
export const pending = ref(false);
export const bands: Record<string, string> = { high: "高", ambiguous: "模糊", low: "低" };
export function percent(value?: number | null) {
  return typeof value === "number" ? (100 * value).toFixed(1) + "%" : "待评测";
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

export async function ask(question: string) {
  if (pending.value || !question.trim()) return;
  pending.value = true;
  const start = performance.now();
  try {
    const response = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: question,
        session_id: crypto.randomUUID(),
        patent_trace: true,
      }),
    });
    if (!response.ok || !response.body) throw new Error("问答服务不可用，请检查 FastAPI 和 Redis");
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "",
      answer = "",
      events: TraceEvent[] | undefined;
    while (true) {
      const { value, done } = await reader.read();
      buffer += value ?? "";
      const lines = buffer.split("\n");
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const event = JSON.parse(line.slice(5));
        if (event.type === "final_answer") answer = event.content;
        if (event.type === "patent_trace") events = event.events;
      }
      if (done) break;
    }
    if (!answer) throw new Error("未收到最终回答，请检查后端日志");
    runs.value.unshift({
      question,
      answer,
      events: events ?? [],
      traced: !!events,
      elapsed: Math.round(performance.now() - start),
    });
    selected.value = 0;
  } finally {
    pending.value = false;
  }
}
