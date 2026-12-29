/**
 * 应答路由与覆盖对账接口。
 *
 * 路径与后端 `backend/app/modules/bid/route/controller.py` 对齐：
 * - `GET    /bid/route`                    路由表
 * - `POST   /bid/route/state`              新增/更新人工位
 * - `DELETE /bid/route/state/{id}`         删除人工位
 * - `POST   /bid/coverage/runs`            触发覆盖对账
 * - `GET    /bid/coverage/latest`          最新覆盖对账快照
 */
import { request, type ExtendedRequestConfig } from "@utils";
import type {
  BidCoverageSnapshot,
  BidRouteStateOut,
  BidRouteStatePayload,
  BidRouteTable,
} from "./types";

const ROUTE_PATH = "/bid/route";
const COVERAGE_PATH = "/bid/coverage";

const BidRouteAPI = {
  route(projectId: number) {
    return request<ApiResponse<BidRouteTable>>({
      url: ROUTE_PATH,
      method: "get",
      params: { project_id: projectId },
    });
  },

  upsertState(body: BidRouteStatePayload) {
    const config: ExtendedRequestConfig = {
      url: `${ROUTE_PATH}/state`,
      method: "post",
      data: body,
      showSuccessMessage: false,
    };
    return request<ApiResponse<BidRouteStateOut>>(config);
  },

  deleteState(stateId: number) {
    const config: ExtendedRequestConfig = {
      url: `${ROUTE_PATH}/state/${stateId}`,
      method: "delete",
      showSuccessMessage: false,
    };
    return request<ApiResponse<null>>(config);
  },

  runCoverage(projectId: number) {
    const config: ExtendedRequestConfig = {
      url: `${COVERAGE_PATH}/runs`,
      method: "post",
      data: { project_id: projectId },
      showSuccessMessage: false,
    };
    return request<ApiResponse<BidCoverageSnapshot>>(config);
  },

  latestCoverage(projectId: number) {
    return request<ApiResponse<BidCoverageSnapshot | null>>({
      url: `${COVERAGE_PATH}/latest`,
      method: "get",
      params: { project_id: projectId },
    });
  },
};

export default BidRouteAPI;
