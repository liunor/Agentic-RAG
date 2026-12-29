import { AxiosHeaders } from "axios";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ReviewMaterial } from "@/api/module_knowledge/review";
import { adaptReviewPendingResponse } from "@/views/module_knowledge/review/responseAdapter";

const rows: ReviewMaterial[] = [
  { id: 10, uuid: "material-10", title: "e2e_knowledge_document", status: "review" },
  { id: 2, uuid: "qa-2", title: "e2e_knowledge_question", status: "review", asset_type: "qa" },
];

const envelope: ApiResponse<ReviewMaterial[]> = {
  code: 0,
  msg: "ok",
  status_code: 200,
  success: true,
  data: rows,
};

describe("adaptReviewPendingResponse", () => {
  it("adapts the Axios response returned by the request client", () => {
    const response = {
      data: envelope,
      status: 200,
      statusText: "OK",
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
    };

    expect(adaptReviewPendingResponse(response)).toEqual({
      records: rows,
      total: 2,
      current: 1,
      size: 2,
    });
  });

  it("also adapts an already unwrapped API envelope", () => {
    expect(adaptReviewPendingResponse(envelope)).toEqual({
      records: rows,
      total: 2,
      current: 1,
      size: 2,
    });
  });
});

describe("审核工作台接线", () => {
  it("页面使用 Axios 响应适配器并提供失败重试", () => {
    const page = readFileSync(resolve(process.cwd(), "src/views/module_knowledge/review/index.vue"), "utf-8");

    expect(page).toContain('import { adaptReviewPendingResponse } from "./responseAdapter";');
    expect(page).toContain("responseAdapter: adaptReviewPendingResponse");
    expect(page).toContain(':error="error"');
    expect(page).toContain('@retry="loadData"');
  });
});
