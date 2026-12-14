import { decision, extraction } from "./fixtures";

export const travel91 = `Build a six-page travel agency website with a destination gallery and booking enquiry form. The client will provide all destination photographs.

The final project budget is ₹40,000. The final project budget is ₹55,000.

The final delivery date is 25 January 2027. The final delivery date is 15 February 2027.

The website must be mobile responsive. A multilingual interface is optional. A customer loyalty programme may be added next year. Do not include online payments.`;

export const travel91Extraction = extraction([
  decision("website", "deliverables", "six-page travel agency website", "six-page travel agency website"),
  decision("gallery", "features", "with a destination gallery", "with a destination gallery"),
  decision("enquiry", "features", "and booking enquiry form", "and booking enquiry form"),
  decision("photos", "responsibilities", "client-provided destination photographs", "The client will provide all destination photographs"),
  decision("budget", "budget", "Maximum project budget ₹40,000", "The final project budget is ₹40,000"),
  decision("delivery", "timeline", "Final delivery date", "The final delivery date is 25 January 2027"),
  decision("responsive", "constraints", "mobile responsiveness", "The website must be mobile responsive"),
  decision("multilingual", "features", "multilingual interface", "A multilingual interface is optional", { intent: "optional" }),
  decision("loyalty", "features", "customer loyalty programme", "A customer loyalty programme may be added next year",
    { status: "unclear", intent: "future", question: "When should the loyalty programme be added?" }),
  decision("payments", "features", "no online payments", "Do not include online payments", { intent: "excluded" }),
]);
