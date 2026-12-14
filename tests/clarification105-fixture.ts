import { decision, extraction, quote } from "./fixtures";
import { inventoryExtraction, inventoryRequest } from "./inventory-coverage-fixture";

export const disputedInventory = inventoryRequest + " Staff can delete products.";
export const disputedExtraction = extraction([...inventoryExtraction.decisions,
  decision("direct-staff-delete", "features", "Staff can delete products", "Staff can delete products"),
]);
export const adminCorrection = "Only Admin users can delete products. Staff users can add and update products, but they must not be allowed to delete products. This overrides the earlier statement allowing Staff users to delete products.";
export const thresholdCorrection = "Send a low-stock alert whenever a product's quantity falls below 10 units.";
export const recipientCorrection = "Send low-stock alerts to inventory managers.";
export const channelCorrection = "Send low-stock alerts via email.";
export const planningPatch = (key: string, description: string, text: string, index = 1) =>
  decision(key, "features", description, null, { intent: "required", status: "confirmed", evidence: [quote(text, `answer-${index}`)] });
