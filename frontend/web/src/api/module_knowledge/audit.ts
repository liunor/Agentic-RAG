import { request } from "@utils";

const API_PATH = "/knowledge/audit";

const AuditAPI = {
  page(query?: AuditPageQuery) {
    return request<ApiResponse<PageResult<CloudCallLog>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },
};

export interface AuditPageQuery extends PageQuery {
  scene?: string;
  user_id?: number;
}

export interface CloudCallLog extends BaseType {
  user_id?: number;
  scene?: string;
  model?: string;
  chunk_ids?: string[];
  token_in?: number;
  token_out?: number;
  call_time?: string;
}

export default AuditAPI;
