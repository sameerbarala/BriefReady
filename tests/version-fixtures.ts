import { decision, extraction, quote } from "./fixtures";

export const versionRequest = "Build a six-page travel agency website with a destination gallery and booking enquiry form. The final project budget is ₹25,000. The final project budget is ₹40,000. The final delivery date is 10 January 2027. The final delivery date is 25 January 2027. The client will provide destination photographs.";
export const versionInitial = extraction([
  decision("travel-website", "deliverables", "Six-page travel agency website", "six-page travel agency website"),
  decision("destination-gallery", "features", "Destination gallery", "a destination gallery"),
  decision("booking-form", "features", "Booking enquiry form", "booking enquiry form"),
  decision("client-photos", "responsibilities", "Client supplies destination photographs", "The client will provide destination photographs"),
]);
export const proposal = "The client has proposed changing the approved budget to ₹55,000.";
export const emptyPatch = extraction([]);

export const proposalPatch = {
  ...emptyPatch,
  conflicts: [{ keys: ["source-project-budget"], explanation: "The latest answer gives a different project budget.",
    evidence: [quote("₹25,000"), quote("₹55,000", "answer-1")] }],
};
