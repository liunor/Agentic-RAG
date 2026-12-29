import { request } from "@utils";

const API_PATH = "/knowledge/category";

const CategoryAPI = {
  pageCategory(query?: CategoryPageQuery) {
    return request<ApiResponse<PageResult<CategoryTable>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  treeCategory() {
    return request<ApiResponse<CategoryNode[]>>({
      url: `${API_PATH}/tree`,
      method: "get",
    });
  },

  listCategory() {
    return request<ApiResponse<CategoryTable[]>>({
      url: `${API_PATH}/list`,
      method: "get",
    });
  },

  detailCategory(id: number) {
    return request<ApiResponse<CategoryTable>>({
      url: `${API_PATH}/detail/${id}`,
      method: "get",
    });
  },

  createCategory(body: CategoryForm) {
    return request<ApiResponse<CategoryTable>>({
      url: `${API_PATH}/create`,
      method: "post",
      data: body,
    });
  },

  updateCategory(id: number, body: CategoryForm) {
    return request<ApiResponse<CategoryTable>>({
      url: `${API_PATH}/update/${id}`,
      method: "put",
      data: body,
    });
  },

  deleteCategory(ids: number[]) {
    return request<ApiResponse>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: ids,
    });
  },
};

export interface CategoryForm extends BaseFormType {
  name?: string;
  parent_id?: number;
  order?: number;
  description?: string;
}

export interface CategoryTable extends BaseType {
  name?: string;
  parent_id?: number;
  order?: number;
  description?: string;
}

export interface CategoryNode extends CategoryTable {
  children?: CategoryNode[];
}

export interface CategoryPageQuery extends PageQuery {
  name?: string;
}

export default CategoryAPI;
