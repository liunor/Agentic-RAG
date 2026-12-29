import { request, type ExtendedRequestConfig } from "@utils";
import { createSSEClient, type SSEClient } from "@utils/sse";
import type { AssetImage } from "./asset";

const API_PATH = "/knowledge/regulation-search";

export interface RegulationStatus {
  configured: boolean;
  ready: boolean;
  kb_id?: number | null;
  kb_name?: string | null;
  material_count: number;
  reason?: "unconfigured" | "kb_unavailable" | "no_materials" | "ready" | null;
}

export interface RegulationSession {
  session_id: string;
  title: string;
  kb_id: number;
  message_count: number;
  created_time?: string | null;
  updated_time?: string | null;
}

export interface RegulationCitation {
  chunk_id: string;
  kb_id?: number | null;
  source_type: "material" | "qa";
  quote: string;
  section?: string | null;
  source_file?: string | null;
  page?: number | null;
  images?: AssetImage[];
}

export type RegulationMessageStatus =
  | "pending"
  | "completed"
  | "failed"
  | "stopped"
  | "streaming"
  | "invalidated";

export interface RegulationMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: RegulationMessageStatus;
  citations: RegulationCitation[];
  attachments: AssetImage[];
  degraded: boolean;
  invalidated_reason?: string | null;
  created_time?: string | null;
}

export interface RegulationSessionDetail extends RegulationSession {
  messages: RegulationMessage[];
}

export interface RegulationStreamStatus {
  stage: string;
  detail?: string;
  evidence_count?: number;
  candidate_count?: number;
  retrieval_query?: string;
}

export interface RegulationStreamFinal {
  message: RegulationMessage;
  session: RegulationSession;
  stopped?: boolean;
}

export interface RegulationStreamHandlers {
  onStatus: (data: RegulationStreamStatus) => void;
  onDelta: (text: string) => void;
  onThinking?: (text: string) => void;
  onFinal: (data: RegulationStreamFinal) => void;
  onError: (message: string) => void;
  onConnection?: (connected: boolean) => void;
  onDone?: (reason: "closed" | "error" | "fatal") => void;
}

const RegulationSearchAPI = {
  status() {
    return request<ApiResponse<RegulationStatus>>({
      url: `${API_PATH}/status`,
      method: "get",
    });
  },

  sessions() {
    return request<ApiResponse<RegulationSession[]>>({
      url: `${API_PATH}/sessions`,
      method: "get",
    });
  },

  createSession(title?: string) {
    const config: ExtendedRequestConfig = {
      url: `${API_PATH}/sessions`,
      method: "post",
      data: { title: title ?? null },
      showSuccessMessage: false,
    };
    return request<ApiResponse<RegulationSession>>(config);
  },

  session(sessionId: string) {
    return request<ApiResponse<RegulationSessionDetail>>({
      url: `${API_PATH}/sessions/${encodeURIComponent(sessionId)}`,
      method: "get",
    });
  },

  deleteSession(sessionId: string) {
    return request<ApiResponse<null>>({
      url: `${API_PATH}/sessions/${encodeURIComponent(sessionId)}`,
      method: "delete",
    });
  },

  stop(sessionId: string, requestId: string) {
    const config: ExtendedRequestConfig = {
      url: `${API_PATH}/sessions/${encodeURIComponent(sessionId)}/stop`,
      method: "post",
      data: { request_id: requestId },
      showSuccessMessage: false,
    };
    return request<ApiResponse<{ stopped: boolean }>>(config);
  },

  /** 一次性 POST SSE：不复用 EventSource，断线后不自动重连（避免重复生成）。 */
  stream(
    sessionId: string,
    body: { question: string; request_id: string; show_thinking?: boolean },
    handlers: RegulationStreamHandlers
  ): SSEClient {
    return createSSEClient({
      url: `${import.meta.env.VITE_APP_BASE_API}${API_PATH}/sessions/${encodeURIComponent(sessionId)}/messages/stream`,
      method: "POST",
      body,
      reconnect: false,
      onStatus: handlers.onConnection,
      onDone: handlers.onDone,
      onFatal: (reason) => handlers.onError(reason),
      onEvent: (event, raw) => {
        let data: unknown;
        try {
          data = JSON.parse(raw);
        } catch {
          return;
        }
        if (event === "status") {
          handlers.onStatus(data as RegulationStreamStatus);
        } else if (event === "delta" || event === "thinking") {
          const text = (data as { text?: string }).text ?? "";
          if (text && event === "delta") handlers.onDelta(text);
          if (text && event === "thinking") handlers.onThinking?.(text);
        } else if (event === "final") {
          handlers.onFinal(data as RegulationStreamFinal);
        } else if (event === "error") {
          handlers.onError((data as { message?: string }).message ?? "制度问答服务暂时不可用，请稍后重试。");
        }
      },
    });
  },
};

export default RegulationSearchAPI;
