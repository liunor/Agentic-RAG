import { request } from "@utils";

const API_PATH = "/knowledge/base";

export interface KnowledgeBase extends BaseType {
  id: number;
  name: string;
  description?: string;
  material_count?: number;
}

export interface KnowledgeBaseForm {
  name: string;
  description?: string;
}

const BaseAPI = {
  list() {
    return request<ApiResponse<KnowledgeBase[]>>({
      url: `${API_PATH}/list`,
      method: "get",
    });
  },

  create(body: KnowledgeBaseForm) {
    return request<ApiResponse<KnowledgeBase>>({
      url: `${API_PATH}/create`,
      method: "post",
      data: body,
    });
  },

  update(id: number, body: KnowledgeBaseForm) {
    return request<ApiResponse<KnowledgeBase>>({
      url: `${API_PATH}/update/${id}`,
      method: "put",
      data: body,
    });
  },

  delete(ids: number[]) {
    return request<ApiResponse>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: ids,
    });
  },
};

export default BaseAPI;
