import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { analysisSchema, clientQuestionSchema } from "../models";
import { AppError } from "./errors";
import type { AnalysisSnapshot } from "../analysis";

const MAX_AGE = 12 * 60 * 60 * 1000;
const signedState = z.object({
  expires: z.number().int(),
  snapshot: analysisSchema.pick({
    title: true, summary: true, sources: true, requirements: true, conflicts: true, clarifications: true,
  }).extend({ resolved: z.array(clientQuestionSchema) }),
});
function digest(payload: string, secret: string) {
  return createHmac("sha256", secret).update("briefready:v1:").update(payload).digest();
}

export function sealState(snapshot: AnalysisSnapshot, secret: string) {
  const payload = Buffer.from(JSON.stringify({ snapshot, expires: Date.now() + MAX_AGE })).toString("base64url");
  return `${payload}.${digest(payload, secret).toString("base64url")}`;
}

export function openState(token: string, secret: string): AnalysisSnapshot {
  const invalid = () => new AppError("invalid_state", 400, "This analysis session is invalid or has expired. Analyse the original request again.");
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) throw invalid();
  const [payload, signature] = token.split(".");
  const expected = digest(payload, secret);
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw invalid();
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  const parsed = signedState.safeParse(decoded);
  if (!parsed.success || parsed.data.expires <= Date.now()) throw invalid();
  return parsed.data.snapshot;
}
