import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@utils", () => ({ request }));
import BidReviewAPI from "@/api/module_bid/review";

beforeEach(() => { request.mockReset(); request.mockResolvedValue({ data: { code: 200, msg: "ok", data: [] } }); });

describe("BidReviewAPI", () => {
  it("gets findings for a snapshot without server-side filters", () => {
    BidReviewAPI.findings(41);
    expect(request).toHaveBeenCalledWith({ url: "/bid/model-roles/review/snapshots/41", method: "get" });
  });

  it("posts a finding disposition without global success messaging", () => {
    const body = { status: "corrected" as const, payload: { before: "old", after: "new" } };
    BidReviewAPI.disposition(9, body);
    expect(request).toHaveBeenCalledWith({ url: "/bid/model-roles/review/findings/9/disposition", method: "post", data: body, showSuccessMessage: false });
  });
});
