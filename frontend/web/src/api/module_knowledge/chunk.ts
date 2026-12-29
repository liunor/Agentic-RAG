import { request } from "@utils";
import type { AssetImage } from "./asset";

const API_PATH = "/knowledge/chunk";

export interface ChunkTable extends BaseType {
  chunk_id: string;
  material_id: number;
  kb_id: number;
  chunk_index: number;
  content: string;
  summary?: string | null;
  page?: number | null;
  paragraph?: string | null;
  structure_type?: string;
  retrieval_mode?: string;
  desensitized?: boolean;
  /** 该切片关联的图片（一个切片可关联多张图，file_url 为稳定完整 MinIO URL） */
  images?: AssetImage[];
}

export interface ChunkPageQuery extends PageQuery {
  material_id: number;
  keyword?: string;
  structure_type?: string;
}

const ChunkAPI = {
  pageChunk(query: ChunkPageQuery) {
    return request<ApiResponse<PageResult<ChunkTable>>>({
      url: `${API_PATH}/page`,
      method: "get",
      params: query,
    });
  },

  updateChunk(chunkId: string, body: { content: string }) {
    return request<ApiResponse<ChunkTable>>({
      url: `${API_PATH}/update/${encodeURIComponent(chunkId)}`,
      method: "put",
      data: body,
    });
  },

  /** 删除切片：正文、锚点、附件与向量同步清理 */
  deleteChunk(chunkIds: string[]) {
    return request<ApiResponse<number>>({
      url: `${API_PATH}/delete`,
      method: "delete",
      data: chunkIds,
    });
  },
};

export default ChunkAPI;
