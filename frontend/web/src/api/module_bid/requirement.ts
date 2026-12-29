import { request } from "@utils";
import type {
  BidDocumentNodeTree,
  BidManualItemCreate,
  BidMarkerList,
  BidReport,
  BidRequirementPointItem,
} from "./types";

export interface ChecklistItem extends BidRequirementPointItem {
  note?: string;
  materials?: string[];
  response_section?: string | null;
}
const base = "/bid/requirement-workbench";
export default {
  latestSnapshot(projectId: number) {
    return request<ApiResponse<{ snapshot_id: number | null }>>({ url: `${base}/projects/${projectId}/latest`, method: "get" });
  },
  prepareSource(projectId: number) {
    return request<ApiResponse<{ snapshot_id: number }>>({ url: `${base}/projects/${projectId}/prepare-source`, method: "post" });
  },
  workbenchItems(snapshotId: number) {
    return request<ApiResponse<ChecklistItem[]>>({ url: `${base}/items`, method: "get", params: { snapshot_id: snapshotId } });
  },
  /** 解析报告：六板块聚合 + 指标 + 自检提示。 */
  report(snapshotId: number) {
    return request<ApiResponse<BidReport>>({ url: `${base}/report`, method: "get", params: { snapshot_id: snapshotId } });
  },
  /** 文档结构节点：按阅读顺序还原章节、段落与表格。 */
  documentNodes(snapshotId: number) {
    return request<ApiResponse<BidDocumentNodeTree>>({ url: `${base}/snapshots/${snapshotId}/nodes`, method: "get" });
  },
  /** 重点标记条款：用于人工分解的防漏检查表。 */
  markers(snapshotId: number) {
    return request<ApiResponse<BidMarkerList>>({ url: `${base}/markers`, method: "get", params: { snapshot_id: snapshotId } });
  },
  /** 人工分解新增事项：来源引用直接指向选中的原文节点。 */
  createManualItem(body: BidManualItemCreate) {
    return request<ApiResponse<ChecklistItem>>({ url: `${base}/items`, method: "post", data: body });
  },
};
