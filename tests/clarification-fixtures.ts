import { decision, extraction } from "./fixtures";

export const shopRequest = "Build an e-commerce website for my clothing store with a product catalogue, shopping cart and online payments. The final project budget is ₹60,000. The final project budget is ₹85,000. The completed website must be delivered by 15 February 2027. The final delivery date is 28 February 2027. I will provide all product photographs.";

export const shopAnswers = [
  "final budget is 60000",
  "final project budget is 60000",
  "The final approved project budget is ₹60,000. This replaces the earlier budget of ₹85,000. Please consider only ₹60,000 as the confirmed project budget.",
] as const;

export const shopDeadline = "The confirmed final delivery deadline is 28 February 2027. This replaces the earlier deadline of 15 February 2027.";

export const shopExtraction = extraction([
  decision("shop", "deliverables", "E-commerce website", "e-commerce website"),
  decision("catalogue", "features", "Product catalogue", "product catalogue"),
  decision("cart", "features", "Shopping cart", "shopping cart"),
  decision("payments", "features", "Online payments", "online payments"),
  decision("photos", "responsibilities", "Client photos", "I will provide all product photographs"),
]);
