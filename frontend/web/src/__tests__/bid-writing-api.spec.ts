/**
 * 标书方案生成 API 层契约测试
 *
 * 校验 `src/api/module_bid/writing.ts` 与后端 `backend/app/modules/bid/writing/controller.py`
 * 的路径 / 方法 / 参数拼装一致（请求工具 `request` 被 mock，不发真实请求）。
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@utils", () => ({ request }));

import BidWritingAPI from "@/api/module_bid/writing";

const OK = { data: { code: 200, msg: "ok", data: null } };

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue(OK);
});

describe("BidWritingAPI — 路径与方法", () => {
  it("rules 以 GET 查询 /bid/writing/rules 并带上 project_id", () => {
    BidWritingAPI.rules(12);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({
      url: "/bid/writing/rules",
      method: "get",
      params: { project_id: 12 },
    });
  });

  it("previewContext 以 POST 提交 /bid/writing/context/preview", () => {
    const body = {
      project_id: 12,
      rule_index: 3,
      requirement_point_ids: ["P-1", "P-2"],
    };

    BidWritingAPI.previewContext(body);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/writing/context/preview",
      method: "post",
      data: body,
    });
  });

  it("page 以 GET 查询 /bid/writing/generations/page 并原样透传查询参数", () => {
    const query = {
      page_no: 2,
      page_size: 20,
      project_id: 12,
      status: "succeeded" as const,
    };

    BidWritingAPI.page(query);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/writing/generations/page",
      method: "get",
      params: query,
    });
  });

  it("create 以 POST 提交 /bid/writing/generations（关掉全局成功提示，避免与页面提示重复）", () => {
    const body = {
      project_id: 12,
      rule_index: 3,
      requirement_point_ids: ["P-1"],
      chapter_ids: [41, 42],
      context_block: "人工确认后的发送范围",
    };

    BidWritingAPI.create(body);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/writing/generations",
      method: "post",
      data: body,
      showSuccessMessage: false,
    });
  });

  it("detail 查询 /bid/writing/generations/{id}", () => {
    BidWritingAPI.detail(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/writing/generations/7",
      method: "get",
    });
  });

  it("prompt 查询 /bid/writing/generations/{id}/prompt（发送全文审计）", () => {
    BidWritingAPI.prompt(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/writing/generations/7/prompt",
      method: "get",
    });
  });

  it("download 以 blob 流请求 /bid/writing/generations/{id}/download", () => {
    BidWritingAPI.download(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/writing/generations/7/download",
      method: "get",
      responseType: "blob",
    });
  });
});
