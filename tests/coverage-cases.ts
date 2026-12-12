import { samples } from "../lib/samples";
import { decision, extraction } from "./fixtures";

export const inventory = samples.find(({ name }) => name === "Inventory audit (fictional)")!.request;
export const inventoryFixture = extraction([
  decision("inventory", "deliverables", "Inventory system", "inventory system for a retail store"),
  decision("low-stock-view", "design", "Colour-coded low-stock view", "A colour-coded low-stock view is optional", { status: "missing", intent: "optional" }),
  decision("barcode-scanning", "features", "Barcode scanning functionality", "Barcode scanning could be added next year", { status: "missing", intent: "future" }),
  decision("budget", "budget", "Project budget", "The budget must not exceed ₹40,000", { status: "unclear" }),
]);

export const coverageCases = [
  {
    id: "inventory", raw: inventory,
    statements: [
      ["Inventory system for a retail store", "required"],
      ["Staff must update stock", "required"],
      ["Managers must export monthly reports", "required"],
      ["Notify the manager only when stock falls below 10 units", "required"],
      ["The budget must not exceed ₹40,000", "required"],
      ["A colour-coded low-stock view is optional", "optional"],
      ["Barcode scanning could be added next year", "future"],
      ["Do not include online payments", "excluded"],
    ],
  },
  {
    id: "ecommerce", raw: "Build an online shop. Staff must export orders. Notify the owner only when the order total exceeds 50 euros. Do not collect birth dates. Gift wrapping is optional.",
    statements: [
      ["Build an online shop", "required"],
      ["Staff must export orders", "required"],
      ["Notify the owner only when the order total exceeds 50 euros", "required"],
      ["Do not collect birth dates", "excluded"],
      ["Gift wrapping is optional", "optional"],
    ],
  },
  {
    id: "mobile", raw: "Build an Android app. Field staff must capture photos. Send a reminder only when the queue reaches 15 jobs. Do not allow public registration.",
    statements: [
      ["Build an Android app", "required"],
      ["Field staff must capture photos", "required"],
      ["Send a reminder only when the queue reaches 15 jobs", "required"],
      ["Do not allow public registration", "excluded"],
    ],
  },
  {
    id: "website", raw: "Build a portfolio site. Include a contact form. Do not collect phone numbers.",
    statements: [["Build a portfolio site", "required"], ["Include a contact form", "required"], ["Do not collect phone numbers", "excluded"]],
  },
  {
    id: "design", raw: "Design a poster. Provide print files. Do not include stock photos.",
    statements: [["Design a poster", "required"], ["Provide print files", "required"], ["Do not include stock photos", "excluded"]],
  },
  {
    id: "content", raw: "Write a newsletter. Include a repair tip. Do not include sponsored links.",
    statements: [["Write a newsletter", "required"], ["Include a repair tip", "required"], ["Do not include sponsored links", "excluded"]],
  },
] as const;
