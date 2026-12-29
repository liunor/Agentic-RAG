import { request } from "@utils";

const API_PATH = "/knowledge/asset";

/**
 * 图片 / 附件引用。
 *
 * `file_url` 是后端数据库里的**稳定完整 MinIO URL**（统一 MINIO_* 配置拼出），
 * 前端直接用它显示，不需要再拼相对路径，也不使用会过期的签名 URL。
 */
export interface AssetImage {
  asset_id: string;
  /** 所属材料ID */
  material_id?: number | null;
  /** 关联切块ID；材料级手动附件为空 */
  chunk_id?: string | null;
  /** 资源类型 */
  asset_type?: string;
  /** 来源：embedded=解析抽取 / uploaded=手动上传 */
  origin?: string | null;
  /** 完整稳定 MinIO URL */
  file_url: string;
  /** 图题 / alt text / 标题路径等可核对上下文 */
  description?: string | null;
  /** 页码（DOCX 无稳定物理页码时为空） */
  page?: number | null;
}

const AssetAPI = {
  /** 按材料列举图片 / 附件（可见性继承材料权限） */
  listAssets(materialId: number) {
    return request<ApiResponse<AssetImage[]>>({
      url: `${API_PATH}/list`,
      method: "get",
      params: { material_id: materialId },
    });
  },

  /** 上传材料图片附件（material_id 必填，作为材料级附件保存） */
  uploadAsset(body: FormData) {
    return request<ApiResponse<AssetImage>>({
      url: `${API_PATH}/upload`,
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  /** 删除图片 / 附件（同步删除对象存储中的对象） */
  deleteAsset(assetIds: string[]) {
    return request<ApiResponse<number>>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: assetIds,
    });
  },
};

export default AssetAPI;
