import { request, type ExtendedRequestConfig } from "@utils";

export type BidRunStatusValue = "pending" | "running" | "blocked" | "completed" | "failed";

export interface BidRunStatus {
  id: number;
  project_id: number;
  document_id: number | null;
  run_key: string;
  status: BidRunStatusValue;
  /** 后端当前阶段（如 parsing / calling_model）；未下发时为 null */
  stage?: string | null;
  /** 阶段内细节（calling_model 阶段为批次进度 "done/total"，如 "3/12"）；未下发时为 null */
  stage_detail?: string | null;
  /** 运行开始时间，服务端本地时间字符串（如 "2026-12-03 09:13:26"） */
  started_at?: string | null;
  error_msg?: string | null;
  result?: { snapshot_id?: number; item_count?: number; marker_omission_count?: number } | null;
}

export default {
  submit(projectId: number, body: { document_id: number; submit_key: string }) {
    const config: ExtendedRequestConfig = {
      url: `/bid/projects/${projectId}/runs`,
      method: "post",
      data: body,
      // 提交后由运行面板接管进度反馈（页面级遮罩 + 阶段文案），
      // 成功提示会与遮罩重复，这里关掉全局成功提示。
      showSuccessMessage: false,
    };
    return request<ApiResponse<BidRunStatus>>(config);
  },
  detail(runId: number) {
    return request<ApiResponse<BidRunStatus>>({ url: `/bid/runs/${runId}`, method: "get" });
  },
  latest(projectId: number) {
    return request<ApiResponse<BidRunStatus | null>>({ url: `/bid/projects/${projectId}/runs/latest`, method: "get" });
  },
};
