import { request } from "@utils";

const API_PATH = "/knowledge/metadata";

export interface KnowledgeMetadataOption {
  id: number;
  field_id: number;
  value: string;
  label: string;
  is_enabled: boolean;
  sort_order: number;
}

export interface KnowledgeMetadataField {
  id: number;
  kb_id: number;
  field_code: string;
  label: string;
  applies_to: "material" | "qa" | "both";
  selection_mode: "single" | "multiple";
  required: boolean;
  filterable: boolean;
  is_enabled: boolean;
  sort_order: number;
  options: KnowledgeMetadataOption[];
}

export interface KnowledgeMetadataOptionInput {
  value: string;
  label: string;
  is_enabled: boolean;
  sort_order: number;
}

export interface KnowledgeMetadataFieldCreate {
  kb_id: number;
  field_code: string;
  label: string;
  applies_to: "material" | "qa" | "both";
  selection_mode: "single" | "multiple";
  required: boolean;
  filterable: boolean;
  is_enabled: boolean;
  sort_order: number;
  options: KnowledgeMetadataOptionInput[];
}

export type KnowledgeMetadataFieldUpdate = Partial<Omit<KnowledgeMetadataFieldCreate, "kb_id" | "field_code">>;
export type AssetMetadata = Record<string, string[]>;

const MetadataAPI = {
  fields(kbId: number, assetKind?: "material" | "qa") {
    return request<ApiResponse<KnowledgeMetadataField[]>>({
      url: `${API_PATH}/fields`,
      method: "get",
      params: { kb_id: kbId, asset_kind: assetKind },
    });
  },

  createField(body: KnowledgeMetadataFieldCreate) {
    return request<ApiResponse<KnowledgeMetadataField>>({
      url: `${API_PATH}/fields`,
      method: "post",
      data: body,
    });
  },

  updateField(id: number, body: KnowledgeMetadataFieldUpdate) {
    return request<ApiResponse<KnowledgeMetadataField>>({
      url: `${API_PATH}/fields/${id}`,
      method: "put",
      data: body,
    });
  },

  disableField(id: number) {
    return request<ApiResponse<null>>({
      url: `${API_PATH}/fields/${id}`,
      method: "delete",
    });
  },
};

export default MetadataAPI;
