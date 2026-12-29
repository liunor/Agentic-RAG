/**
 * 知识库台账「行身份」守卫
 *
 * 台账把一般文本材料（kb_material）与问答对（kb_qa）合并为同一张列表，
 * 两表主键空间独立 —— 同一个数字 id 可能同时存在于两表。因此：
 *
 * - 行身份必须是 (asset_type, id)，只用数字 id 定位会误伤另一张表的行；
 * - 批量删除 / 解析 / 审核必须按 asset_type 分组后再调用对应接口。
 *
 * 这些是纯函数，故直接单测（页面组件依赖构建期自动导入，单测环境无法求值）。
 */
import { describe, expect, it } from "vitest";

import {
  DOCUMENT_FILE_EXTENSIONS,
  QA_FILE_EXTENSIONS,
  acceptOf,
  assetRowKey,
  fileExtensionOf,
  groupRowsByAssetType,
  idsByAssetType,
  isAllowedFileExtension,
  normalizeAssetType,
  structureTypeLabel,
} from "@/utils/knowledge";

describe("台账行身份", () => {
  it("缺省资产类型归为一般文本", () => {
    expect(normalizeAssetType(undefined)).toBe("material");
    expect(normalizeAssetType(null)).toBe("material");
    expect(normalizeAssetType("material")).toBe("material");
    expect(normalizeAssetType("qa")).toBe("qa");
  });

  it("同号不同型的两行不是同一行", () => {
    const material = { id: 7, asset_type: "material" as const };
    const qa = { id: 7, asset_type: "qa" as const };
    expect(assetRowKey(material)).not.toBe(assetRowKey(qa));
    expect(assetRowKey(material)).toBe("material:7");
    expect(assetRowKey(qa)).toBe("qa:7");
  });

  it("按类型分组不丢行（含缺省类型）", () => {
    const rows = [
      { id: 1, asset_type: "material" as const },
      { id: 2, asset_type: "qa" as const },
      { id: 3 },
      { id: 4, asset_type: "qa" as const },
    ];
    const groups = groupRowsByAssetType(rows);
    expect(groups.get("material")!.map((r) => r.id)).toEqual([1, 3]);
    expect(groups.get("qa")!.map((r) => r.id)).toEqual([2, 4]);
    expect(groups.get("material")!.length + groups.get("qa")!.length).toBe(rows.length);
  });

  it("取 id 时按类型过滤并丢弃没有 id 的行", () => {
    const rows = [
      { id: 1, asset_type: "material" as const },
      { id: 2, asset_type: "qa" as const },
      { asset_type: "material" as const },
    ];
    expect(idsByAssetType(rows, "material")).toEqual([1]);
    expect(idsByAssetType(rows, "qa")).toEqual([2]);
  });
});

describe("入库文件格式契约", () => {
  it("文档白名单与后端一致（PDF/TXT/MD/Markdown/DOCX/XLSX/XLSM）", () => {
    expect([...DOCUMENT_FILE_EXTENSIONS]).toEqual(["pdf", "txt", "md", "markdown", "docx", "xlsx", "xlsm"]);
    expect(isAllowedFileExtension("方案.PDF", DOCUMENT_FILE_EXTENSIONS)).toBe(true);
    expect(isAllowedFileExtension("方案.markdown", DOCUMENT_FILE_EXTENSIONS)).toBe(true);
    expect(isAllowedFileExtension("方案.docx", DOCUMENT_FILE_EXTENSIONS)).toBe(true);
    expect(isAllowedFileExtension("报价.xlsx", DOCUMENT_FILE_EXTENSIONS)).toBe(true);
    expect(isAllowedFileExtension("报价.xlsm", DOCUMENT_FILE_EXTENSIONS)).toBe(true);
    // 老版二进制格式不支持（后端 python-docx/openpyxl 只认 OOXML）
    expect(isAllowedFileExtension("方案.doc", DOCUMENT_FILE_EXTENSIONS)).toBe(false);
    expect(isAllowedFileExtension("报价.xls", DOCUMENT_FILE_EXTENSIONS)).toBe(false);
  });

  it("问答对白名单与后端一致（XLSX/XLSM/TXT）", () => {
    expect([...QA_FILE_EXTENSIONS]).toEqual(["xlsx", "xlsm", "txt"]);
    expect(isAllowedFileExtension("问答.xlsm", QA_FILE_EXTENSIONS)).toBe(true);
    expect(isAllowedFileExtension("问答.pdf", QA_FILE_EXTENSIONS)).toBe(false);
  });

  it("accept 取值由白名单派生", () => {
    expect(acceptOf(DOCUMENT_FILE_EXTENSIONS)).toBe(".pdf,.txt,.md,.markdown,.docx,.xlsx,.xlsm");
    expect(acceptOf(QA_FILE_EXTENSIONS)).toBe(".xlsx,.xlsm,.txt");
  });

  it("扩展名解析：无扩展名 / 结尾点 / 大写", () => {
    expect(fileExtensionOf("a.pdf")).toBe("pdf");
    expect(fileExtensionOf("A.PDF")).toBe("pdf");
    expect(fileExtensionOf("noext")).toBe("");
    expect(fileExtensionOf("trailing.")).toBe("");
  });
});

describe("切片结构类型文案", () => {
  it("已知取值给中文标签，未知取值原样返回", () => {
    expect(structureTypeLabel("table_row")).toBe("表格行（记录级）");
    expect(structureTypeLabel("custom_type")).toBe("custom_type");
    expect(structureTypeLabel(null)).toBe("—");
  });
});
