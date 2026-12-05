import { createApi } from "../../../lib/server/api";

export const runtime = "nodejs";
export const maxDuration = 60;
export const POST = createApi().analyse;
