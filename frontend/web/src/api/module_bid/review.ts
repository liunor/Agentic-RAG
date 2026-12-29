import { request, type ExtendedRequestConfig } from "@utils";
import type { BidReviewFinding, BidReviewFindingDisposition } from "./types";

const REVIEW_PATH = "/bid/model-roles/review";

const BidReviewAPI = {
  findings(snapshotId: number) {
    return request<ApiResponse<BidReviewFinding[]>>({
      url: `${REVIEW_PATH}/snapshots/${snapshotId}`,
      method: "get",
    });
  },

  disposition(findingId: number, body: BidReviewFindingDisposition) {
    const config: ExtendedRequestConfig = {
      url: `${REVIEW_PATH}/findings/${findingId}/disposition`,
      method: "post",
      data: body,
      showSuccessMessage: false,
    };
    return request<ApiResponse<BidReviewFinding>>(config);
  },
};

export default BidReviewAPI;
