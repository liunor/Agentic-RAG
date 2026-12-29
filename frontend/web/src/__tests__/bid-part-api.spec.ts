/**
 * 商务格式件 API 层契约测试
 *
 * 校验 `src/api/module_bid/part.ts` 与后端 `backend/app/modules/bid/part/controller.py`
 * 的路径 / 方法 / 参数拼装一致（请求工具 `request` 被 mock，不发真实请求）。
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@utils", () => ({ request }));

import BidPartAPI from "@/api/module_bid/part";

const OK = { data: { code: 200, msg: "ok", data: null } };

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue(OK);
});

describe("BidPartAPI — 路径与方法", () => {
  it("upload 以 multipart 提交到 /bid/parts/upload", () => {
    const body = new FormData();
    body.append("project_id", "3");
    body.append("file", new File(["x"], "投标函.docx"));

    BidPartAPI.upload(body);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/upload",
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
    });
  });

  it("page 以 GET 查询 /bid/parts/page 并原样透传查询参数", () => {
    const query = {
      page_no: 2,
      page_size: 20,
      project_id: 3,
      parse_status: "parsed" as const,
      status: 0,
    };

    BidPartAPI.page(query);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/page",
      method: "get",
      params: query,
    });
  });

  it("profile 以 GET 查询 /bid/parts/profile 并带上 project_id", () => {
    BidPartAPI.profile(3);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/profile",
      method: "get",
      params: { project_id: 3 },
    });
  });

  it("updateProfile 以 PUT 提交 /bid/parts/profile（project_id 走查询参数，键值对走请求体）", () => {
    const body = { profile: { bidder_name: "某某科技有限公司" } };

    BidPartAPI.updateProfile(3, body);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/profile",
      method: "put",
      params: { project_id: 3 },
      data: body,
    });
  });

  it("detail 查询 /bid/parts/{id}", () => {
    BidPartAPI.detail(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/7",
      method: "get",
    });
  });

  it("remove 以 DELETE 请求 /bid/parts/{id}", () => {
    BidPartAPI.remove(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/7",
      method: "delete",
    });
  });

  it("reparse 以 POST 请求 /bid/parts/{id}/reparse", () => {
    BidPartAPI.reparse(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/7/reparse",
      method: "post",
    });
  });

  it("slots 查询 /bid/parts/{id}/slots", () => {
    BidPartAPI.slots(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/7/slots",
      method: "get",
    });
  });

  it("updateSlots 以 PUT 提交 /bid/parts/{id}/slots 并携带请求体", () => {
    const body = {
      items: [
        { id: 11, value_source: "manual" as const, value_key: null, value_text: "张三", status: "mapped" as const },
      ],
    };

    BidPartAPI.updateSlots(7, body);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/7/slots",
      method: "put",
      data: body,
    });
  });

  it("fill 以 POST 请求 /bid/parts/{id}/fill", () => {
    BidPartAPI.fill(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/7/fill",
      method: "post",
    });
  });

  it("download 以 blob 流请求 /bid/parts/{id}/download", () => {
    BidPartAPI.download(7);

    expect(request).toHaveBeenCalledWith({
      url: "/bid/parts/7/download",
      method: "get",
      responseType: "blob",
    });
  });
});
