/**
 * 标书方案生成接口。
 *
 * 路径与后端 `backend/app/modules/bid/writing/controller.py` 对齐：
 * - `GET    /bid/writing/rules`                   项目评分规则下拉
 * - `POST   /bid/writing/context/preview`        (b) 槽预览组装（发送范围确认）
 * - `GET    /bid/writing/generations/page`        生成记录分页
 * - `POST   /bid/writing/generations`             触发生成（后台执行，轮询详情取进度）
 * - `GET    /bid/writing/generations/{id}`         生成详情（状态 / 指标 / 审计文本）
 * - `GET    /bid/writing/generations/{id}/prompt`  发送全文（审计）
 * - `GET    /bid/writing/generations/{id}/download` docx 产物下载
 */
import { request, type ExtendedRequestConfig } from "@utils";
import type {
  BidWritingContextPreview,
  BidWritingContextPreviewPayload,
  BidWritingGeneration,
  BidWritingGenerationCreatePayload,
  BidWritingGenerationDetail,
  BidWritingGenerationQuery,
  BidWritingRule,
} from "./types";

const API_PATH = "/bid/writing";

export interface BidWritingGenerationPageQuery extends BidWritingGenerationQuery {
  page_no: number;
  page_size: number;
  order_by?: unknown;
}

const BidWritingAPI = {
  /** 评分规则下拉：index 提交时原样传回 */
  rules(projectId: number) {
    return request<ApiResponse<BidWritingRule[]>>({
      url: `${API_PATH}/rules`,
      method: "get",
      params: { project_id: projectId },
    });
  },

  /** (b) 槽预览组装：结果供人工增删确认后再提交 */
  previewContext(body: BidWritingContextPreviewPayload) {
    return request<ApiResponse<BidWritingContextPreview>>({
      url: `${API_PATH}/context/preview`,
      method: "post",
      data: body,
    });
  },

  page(query: BidWritingGenerationPageQuery) {
    return request<ApiResponse<PageResult<BidWritingGeneration>>>({
      url: `${API_PATH}/generations/page`,
      method: "get",
      params: query,
    });
  },

  /** 触发生成：后台执行，提交后由轮询跟踪进度 */
  create(body: BidWritingGenerationCreatePayload) {
    const config: ExtendedRequestConfig = {
      url: `${API_PATH}/generations`,
      method: "post",
      data: body,
      // 提交后由页面接管进度反馈（列表 + 已用时长），全局成功提示会与页面提示重复，
      // 这里关掉全局成功提示（与一期 run 面板同一口径）。
      showSuccessMessage: false,
    };
    return request<ApiResponse<BidWritingGeneration>>(config);
  },

  detail(id: number) {
    return request<ApiResponse<BidWritingGenerationDetail>>({
      url: `${API_PATH}/generations/${id}`,
      method: "get",
    });
  },

  /** 发送全文（审计） */
  prompt(id: number) {
    return request<ApiResponse<{ id: number; prompt_text: string }>>({
      url: `${API_PATH}/generations/${id}/prompt`,
      method: "get",
    });
  },

  /** docx 产物下载：二进制流，文件名取 Content-Disposition */
  download(id: number) {
    return request<Blob>({
      url: `${API_PATH}/generations/${id}/download`,
      method: "get",
      responseType: "blob",
    });
  },
};

export default BidWritingAPI;
