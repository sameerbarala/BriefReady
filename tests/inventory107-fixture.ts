import { decision, extraction } from "./fixtures";

const compound = "The application must allow staff to add, update and delete products, track stock levels and send low-stock alerts";
const restriction = "Only Admin users can delete products";

export const inventory107 = `Build an inventory management system for a small retail business.

The system must support two user roles: Admin and Staff.

${compound}.

${restriction}.

Barcode scanning is optional, and a supplier management module may be added next year.

Do not include online payments.

The client will provide all existing product data.

The application must be mobile responsive.

The final project budget is ₹60,000.

The final project budget is ₹80,000.

The final delivery date is 20 February 2027.

The final delivery date is 10 March 2027.`;

export const inventory107Extraction = extraction([
  decision("allow-add", "features", "Allow staff to add products", compound, { explanation: "The original request grants this action." }),
  decision("staff-add", "features", "Staff can add products", compound),
  decision("allow-update", "features", "Allow staff to update products", compound, { explanation: "The original request grants this action." }),
  decision("staff-update", "features", "Staff can update products", compound),
  decision("staff-delete", "features", "Staff can delete products", compound),
  decision("admin-delete", "features", restriction, restriction),
  decision("staff-all", "features", "Staff can add, update and delete products", compound),
  decision("roles", "constraints", "Admin and Staff roles", "The system must support two user roles: Admin and Staff"),
  decision("barcode", "features", "Implement barcode scanning", "Barcode scanning"),
  decision("supplier", "features", "Add supplier management", "a supplier management module"),
  decision("payments", "features", "Include online payments", "online payments"),
  decision("product-data", "responsibilities", "Client will provide all existing product data", "The client will provide all existing product data"),
  decision("responsive", "acceptance", "Mobile responsiveness", "The application must be mobile responsive"),
]);
