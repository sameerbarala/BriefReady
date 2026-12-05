import { providerStatus } from "../../../lib/server/provider-config";

export function GET() {
  return Response.json({ status: "ok", ...providerStatus() }, {
    headers: { "Cache-Control": "no-store" },
  });
}
