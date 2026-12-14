import { decision, extraction, quote } from "./fixtures";

const compound = "The system must allow staff to add, update and delete products, track stock levels and receive low-stock alerts";
const restriction = "Only Admin users can delete products";
export const inventoryRequest = `Build an inventory management system for a small retail business. ${compound}.

The system must support two user roles: Admin and Staff. The following restriction qualifies the broader permission. ${restriction}.

Barcode scanning is optional. A supplier management module may be added next year. Do not include online payments.

The final project budget is ₹60,000. The final project budget is ₹80,000.

The final delivery date is 20 February 2027. The final delivery date is 10 March 2027.

The client will provide all existing product data. The application must be mobile responsive.`;

export const inventoryExtraction = extraction([
  decision("product-add", "features", "Staff can add products", compound),
  decision("product-update", "features", "Staff can update products", compound),
  decision("staff-delete", "features", "Staff can delete products", compound),
  decision("admin-delete", "features", restriction, restriction),
  decision("roles", "constraints", "Admin and Staff roles", "The system must support two user roles: Admin and Staff"),
  decision("product-data", "responsibilities", "Client supplies existing product data", "The client will provide all existing product data"),
]);

export const thresholdAnswer = "Trigger low-stock alerts when stock falls below 7 units.";
export const thresholdExtraction = extraction([
  decision("coverage-stock-threshold", "features", "Stock falls below 7 units", null, {
    status: "confirmed", intent: "required", evidence: [quote("stock falls below 7 units", "answer-1")],
  }),
]);
