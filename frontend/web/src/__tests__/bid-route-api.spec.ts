import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@utils", () => ({ request }));
import BidRouteAPI from "@/api/module_bid/route";

beforeEach(() => { request.mockReset(); request.mockResolvedValue({ data: { code: 200, msg: "ok", data: null } }); });

describe("BidRouteAPI", () => {
  it("GET route", () => { BidRouteAPI.route(3); expect(request).toHaveBeenCalledWith({ url: "/bid/route", method: "get", params: { project_id: 3 } }); });
  it("POST upsert state without global success", () => { const body = { project_id: 3, from_kind: "slot", from_ref_key: "slot:4", action: "final_confirm" as const, payload: {} }; BidRouteAPI.upsertState(body); expect(request).toHaveBeenCalledWith({ url: "/bid/route/state", method: "post", data: body, showSuccessMessage: false }); });
  it("DELETE state", () => { BidRouteAPI.deleteState(7); expect(request).toHaveBeenCalledWith({ url: "/bid/route/state/7", method: "delete", showSuccessMessage: false }); });
  it("POST coverage run", () => { BidRouteAPI.runCoverage(3); expect(request).toHaveBeenCalledWith({ url: "/bid/coverage/runs", method: "post", data: { project_id: 3 }, showSuccessMessage: false }); });
  it("GET latest coverage", () => { BidRouteAPI.latestCoverage(3); expect(request).toHaveBeenCalledWith({ url: "/bid/coverage/latest", method: "get", params: { project_id: 3 } }); });
});
