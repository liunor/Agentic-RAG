import type { AxiosResponse } from "axios";
import type { ReviewMaterial } from "@/api/module_knowledge/review";

type ReviewPendingEnvelope = ApiResponse<ReviewMaterial[]>;
type ReviewPendingResponse = ReviewPendingEnvelope | AxiosResponse<ReviewPendingEnvelope>;

export function adaptReviewPendingResponse(response: ReviewPendingResponse) {
  const body = "status" in response ? response.data : response;
  const rows = body.data ?? [];
  return { records: rows, total: rows.length, current: 1, size: Math.max(rows.length, 1) };
}
