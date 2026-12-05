import { providerConfigured } from "../../../lib/server/provider";

export function GET() {
  return Response.json({ status: "ok", analysisConfigured: providerConfigured() }, {
    headers: { "Cache-Control": "no-store" },
  });
}
