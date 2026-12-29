/**
 * 知识库图片入库与复用的前端契约守卫
 *
 * 对齐 docs/PROJECT-ARCHITECTURE.md 的图片资产边界：
 *
 * - 图片扩展名单单定义，**不混入**文档解析白名单（也不能放宽原件解析格式）；
 * - 资产接口沿用既有材料路径与权限（不新增菜单 / 权限节点）；
 * - 前端按后端给的**稳定完整 URL** 直接显示图片，不拼相对路径；
 * - 切片与问答证据都带可选图片数组，引用项结构不变。
 */
import { describe, expect, it, vi } from "vitest";

import AssetAPI, { type AssetImage } from "@/api/module_knowledge/asset";
import ChunkAPI from "@/api/module_knowledge/chunk";
import MaterialAPI from "@/api/module_knowledge/material";
import QAAPI, { type EvidenceItem } from "@/api/module_knowledge/qa";
import {
  DOCUMENT_FILE_EXTENSIONS,
  IMAGE_FILE_EXTENSIONS,
  acceptOf,
  isAllowedFileExtension,
} from "@/utils/knowledge";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

// 只替换 request，避免拉起 @utils 桶文件里的运行时副作用
vi.mock("@utils", () => ({ request: requestMock }));

interface RequestConfig {
  url: string;
  method: string;
  params?: Record<string, unknown>;
  data?: unknown;
  headers?: Record<string, string>;
}

/** 取最近一次请求配置（未发起请求时直接失败，避免断言落空） */
function firstRequest(): RequestConfig {
  const call = requestMock.mock.calls[0];
  if (!call) throw new Error("请求未被调用");
  return call[0] as RequestConfig;
}

describe("图片扩展名契约", () => {
  it("图片白名单与后端 core/formats.KNOWLEDGE_IMAGE_EXTENSIONS 一致", () => {
    expect([...IMAGE_FILE_EXTENSIONS]).toEqual(["png", "jpg", "jpeg", "gif", "bmp", "webp"]);
    expect(acceptOf(IMAGE_FILE_EXTENSIONS)).toBe(".png,.jpg,.jpeg,.gif,.bmp,.webp");
  });

  it("图片白名单独立于文档解析白名单", () => {
    for (const ext of IMAGE_FILE_EXTENSIONS) {
      expect(DOCUMENT_FILE_EXTENSIONS).not.toContain(ext);
    }
    for (const ext of DOCUMENT_FILE_EXTENSIONS) {
      expect(IMAGE_FILE_EXTENSIONS).not.toContain(ext);
    }
    // 文档原件格式不能因为支持图片而放宽
    expect(isAllowedFileExtension("方案.png", DOCUMENT_FILE_EXTENSIONS)).toBe(false);
    expect(isAllowedFileExtension("方案.docx", IMAGE_FILE_EXTENSIONS)).toBe(false);
    expect(isAllowedFileExtension("图纸.JPEG", IMAGE_FILE_EXTENSIONS)).toBe(true);
  });
});

describe("资产接口契约", () => {
  it("从材料接口读取原件大小上限", () => {
    requestMock.mockClear();
    MaterialAPI.uploadLimits();
    expect(firstRequest()).toMatchObject({ url: "/knowledge/material/upload-limits", method: "get" });
  });

  it("按材料列举图片走既有材料权限下的资产列表接口", () => {
    requestMock.mockClear();
    AssetAPI.listAssets(42);
    const config = firstRequest();
    expect(config.url).toBe("/knowledge/asset/list");
    expect(config.method).toBe("get");
    expect(config.params).toEqual({ material_id: 42 });
  });

  it("上传走 multipart 并携带 material_id", () => {
    requestMock.mockClear();
    const body = new FormData();
    body.append("file", new Blob(["x"]), "figure.png");
    body.append("material_id", "42");
    AssetAPI.uploadAsset(body);
    const config = firstRequest();
    expect(config.url).toBe("/knowledge/asset/upload");
    expect(config.method).toBe("post");
    expect(config.headers?.["Content-Type"]).toBe("multipart/form-data");
    expect((config.data as FormData).get("material_id")).toBe("42");
  });

  it("删除按资源标识列表提交", () => {
    requestMock.mockClear();
    AssetAPI.deleteAsset(["a1", "a2"]);
    const config = firstRequest();
    expect(config.url).toBe("/knowledge/asset/delete");
    expect(config.method).toBe("delete");
    expect(config.data).toEqual(["a1", "a2"]);
  });
});

describe("图片展示契约", () => {
  it("切片与证据都带可选图片数组，图片地址是后端给的完整 URL", () => {
    const image: AssetImage = {
      asset_id: "asset-1",
      material_id: 42,
      chunk_id: "chunk-1",
      asset_type: "image",
      origin: "embedded",
      file_url: "http://minio:9000/studio/knowledge/01-Sources/7/images/42/asset-1.png",
      description: "技术方案",
    };
    const evidence: EvidenceItem = {
      kb_id: 7,
      chunk_id: "chunk-1",
      source_type: "material",
      content: "正文预览",
      images: [image],
    };
    expect(evidence.images?.[0]?.file_url.startsWith("http://")).toBe(true);
    // 引用项结构不变：图片不是独立引用
    expect(evidence).not.toHaveProperty("citations");
  });

  it("问答接口路径不因带图而变化", () => {
    requestMock.mockClear();
    QAAPI.ask({ kb_id: 7, question: "图片在哪" });
    expect(firstRequest().url).toBe("/knowledge/qa/ask");
  });

  it("切片分页接口路径保持不变", () => {
    requestMock.mockClear();
    ChunkAPI.pageChunk({ material_id: 42, page_no: 1, page_size: 20 });
    const config = firstRequest();
    expect(config.url).toBe("/knowledge/chunk/page");
    expect(config.params?.material_id).toBe(42);
  });
});
