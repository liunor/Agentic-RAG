/**
 * 标书素材库 API 层契约测试
 *
 * 校验 `src/api/module_bid/material.ts` 与后端 `backend/app/modules/bid/material/controller.py`
 * 的路径 / 方法 / 参数拼装一致（请求工具 `request` 被 mock，不发真实请求）。
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@utils", () => ({ request }));

import BidMaterialAPI from "@/api/module_bid/material";

const OK = { data: { code: 200, msg: "ok", data: null } };

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue(OK);
});

describe("BidMaterialAPI — 路径与方法", () => {
  it("upload 以 multipart 提交到 /bid/materials/upload", () => {
    const body = new FormData();
    body.append("file", new File(["x"], "a.docx"));

    BidMaterialAPI.upload(body);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/upload",
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  });

  it("page 以 GET 查询 /bid/materials/page 并原样透传查询参数", () => {
    const query = {
      page_no: 2,
      page_size: 20,
      title: "历史投标",
      source_project_name: "某某项目",
      extract_status: "parsed" as const,
      status: 0,
    };

    BidMaterialAPI.page(query);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/page",
      method: "get",
      params: query,
    });
  });

  it("chaptersPage 查询 /bid/materials/chapters/page", () => {
    const query = {
      page_no: 1,
      page_size: 10,
      keyword: "售后",
      tag: "资质",
      status: "available" as const,
      source_project_name: "某某项目",
    };

    BidMaterialAPI.chaptersPage(query);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/chapters/page",
      method: "get",
      params: query,
    });
  });

  it("detail 查询 /bid/materials/{id}", () => {
    BidMaterialAPI.detail(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/7",
      method: "get",
    });
  });

  it("update 以 PUT 提交 /bid/materials/{id} 并携带请求体", () => {
    const body = { title: "新标题", source_project_name: null, remark: null, status: 1 };

    BidMaterialAPI.update(7, body);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/7",
      method: "put",
      data: body,
    });
  });

  it("remove 以 DELETE 请求 /bid/materials/{id}", () => {
    BidMaterialAPI.remove(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/7",
      method: "delete",
    });
  });

  it("reextract 以 POST 请求 /bid/materials/{id}/reextract", () => {
    BidMaterialAPI.reextract(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/7/reextract",
      method: "post",
    });
  });


  it("extractionPreview 以 GET 查询只读分流对照预览", () => {
    BidMaterialAPI.extractionPreview(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/materials/7/extraction-preview",
      method: "get",
    });
  });

  it("confirmExtraction 与 undoExtraction 使用约定路径和请求体", () => {
    const confirmation = {
      source_hash: "sha256-abc", parser_version: "p1", rule_version: "r1", method: "single" as const,
      decisions: [{ item_id: "item-review", decision: "excluded" as const, note: "经人工核对" }],
    };
    BidMaterialAPI.confirmExtraction(7, confirmation);
    expect(request).toHaveBeenLastCalledWith({
      url: "/bid/materials/7/extraction-preview/confirm", method: "post", data: confirmation,
    });
    const undo = { decision_ids: [9], note: "误操作" };
    BidMaterialAPI.undoExtraction(7, undo);
    expect(request).toHaveBeenLastCalledWith({
      url: "/bid/materials/7/extraction-preview/undo", method: "post", data: undo,
    });
  });
});
