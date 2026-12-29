import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("@utils", () => ({ request }));

import BidAssemblyAPI from "@/api/module_bid/assembly";

const OK = { data: { code: 200, msg: "ok", data: null } };

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue(OK);
});

describe("BidAssemblyAPI — 路径与方法", () => {
  it("create POST /bid/assembly/tasks", () => {
    const body = { project_id: 3, part_ids: [2, 1], options: { rebuild_toc: true } };
    BidAssemblyAPI.create(body);
    expect(request).toHaveBeenCalledWith({
      url: "/bid/assembly/tasks",
      method: "post",
      data: body,
      showSuccessMessage: false,
    });
  });

  it("page GET /bid/assembly/tasks/page", () => {
    const query = { page_no: 2, page_size: 20, project_id: 3, status: "running" as const };
    BidAssemblyAPI.page(query);
    expect(request).toHaveBeenCalledWith({ url: "/bid/assembly/tasks/page", method: "get", params: query });
  });

  it("detail GET /bid/assembly/tasks/{task_id}", () => {
    BidAssemblyAPI.detail(7);
    expect(request).toHaveBeenCalledWith({ url: "/bid/assembly/tasks/7", method: "get" });
  });

  it("retry POST /bid/assembly/tasks/{task_id}/retry", () => {
    BidAssemblyAPI.retry(7);
    expect(request).toHaveBeenCalledWith({ url: "/bid/assembly/tasks/7/retry", method: "post", showSuccessMessage: false });
  });

  it("download GET blob /bid/assembly/tasks/{task_id}/download", () => {
    BidAssemblyAPI.download(7);
    expect(request).toHaveBeenCalledWith({ url: "/bid/assembly/tasks/7/download", method: "get", responseType: "blob" });
  });

  it("remove DELETE /bid/assembly/tasks/{task_id}", () => {
    BidAssemblyAPI.remove(7);
    expect(request).toHaveBeenCalledWith({ url: "/bid/assembly/tasks/7", method: "delete", showSuccessMessage: false });
  });
});
