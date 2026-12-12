import { decision, extraction, quote } from "./fixtures";

export const travelRequest = "Build a six-page travel agency website with a destination gallery and a booking enquiry form. The client will provide all destination photographs. The booking form fields and submission destination have not been decided. The total project budget is ₹40,000. Do not include online payments.";
export const travelFields = "The booking enquiry form must collect the customer's full name, email address, phone number, preferred destination and travel date.";
export const travelRouting = "All booking enquiries must be sent to the travel agency's official email address, enquiries@example.com.";
export const travelExtraction = extraction([
  decision("travel-website", "deliverables", "Six-page travel agency website", "six-page travel agency website"),
  decision("destination-gallery", "features", "Destination gallery", "a destination gallery"),
  decision("booking-form", "features", "Booking enquiry form", "a booking enquiry form"),
  decision("client-photos", "responsibilities", "Client supplies destination photographs", "The client will provide all destination photographs"),
  decision("booking-form-fields", "features", "Booking form fields", null, { question: "What should the booking form collect?" }),
  decision("booking-submission-destination", "integrations", "Destination for booking form submissions", null,
    { question: "Where should booking form submissions be sent?" }),
  decision("payment-exclusion", "features", "Exclude online payments", "Do not include online payments", { intent: "excluded" }),
]);

export const travelFieldPatch = extraction([
  decision("booking-form-fields", "features", "Booking enquiry form fields", null,
    { status: "confirmed", intent: "required", evidence: [quote(travelFields, "answer-1")] }),
]);
export const travelRoutingPatch = extraction([
  decision("enquiry-email-recipient", "features", "Email recipient for form submissions", null, {
    status: "confirmed", intent: "required", evidence: [quote(travelRouting, "answer-2")],
  }),
]);
