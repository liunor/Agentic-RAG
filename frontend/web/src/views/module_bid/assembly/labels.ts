import type { BidAssemblyStatus } from "@/api/module_bid/types";

export const BID_ASSEMBLY_ACTIVE_STATUSES: BidAssemblyStatus[] = ["draft", "running"];

export const BID_ASSEMBLY_STATUS_LABEL: Record<BidAssemblyStatus, string> = {
  draft: "common.bid.assembly.statusDraft",
  running: "common.bid.assembly.statusRunning",
  done: "common.bid.assembly.statusDone",
  failed: "common.bid.assembly.statusFailed",
};

export const BID_ASSEMBLY_STATUS_TAG: Record<BidAssemblyStatus, "info" | "warning" | "success" | "danger"> = {
  draft: "info",
  running: "warning",
  done: "success",
  failed: "danger",
};

export function isActiveAssemblyStatus(status?: string | null): boolean {
  return status != null && BID_ASSEMBLY_ACTIVE_STATUSES.includes(status as BidAssemblyStatus);
}
