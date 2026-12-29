import { beforeEach, describe, expect, it, vi } from "vitest";
import QAPairAPI from "@/api/module_knowledge/qa_pair";
import { canOpenContentUnits } from "@/utils/knowledge";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));
vi.mock("@utils", () => ({ request: requestMock }));

describe("material-owned QA content units", () => {
  beforeEach(() => requestMock.mockClear());

  it("loads QA rows by both KB and parent material", () => {
    QAPairAPI.page({ kb_id: 7, material_id: 42, page_no: 1, page_size: 20 });

    expect(requestMock).toHaveBeenCalledWith({
      url: "/knowledge/qa-pair/page",
      method: "get",
      params: { kb_id: 7, material_id: 42, page_no: 1, page_size: 20 },
    });
  });

  it("includes the parent material on QA imports without touching the retrieval endpoint", () => {
    const body = new FormData();
    body.append("kb_id", "7");
    QAPairAPI.import(body, { content_type: null, tags: [], material_id: 42 });

    const config = requestMock.mock.calls[0]?.[0];
    expect(config?.url).toBe("/knowledge/qa-pair/import");
    expect((config?.data as FormData).get("material_id")).toBe("42");
    expect(config?.url).not.toContain("/knowledge/qa/ask");
  });

  it("allows standalone QA imports without a parent material", () => {
    const body = new FormData();
    body.append("kb_id", "7");
    QAPairAPI.import(body, { content_type: null, tags: [], material_id: undefined });

    const config = requestMock.mock.calls[0]?.[0];
    expect(config?.url).toBe("/knowledge/qa-pair/import");
    expect((config?.data as FormData).has("material_id")).toBe(false);
  });

  it("treats the QA collection parent as a material row that can open its QA content drawer", () => {
    expect(canOpenContentUnits({ id: 42, asset_type: "material", material_kind: "qa_collection" })).toBe(true);
    expect(canOpenContentUnits({ id: 42, asset_type: "qa" })).toBe(false);
  });
});
