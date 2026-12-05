import { describe, expect, it, vi } from "vitest";
import { createApi } from "../lib/server/api";
import { openState, sealState } from "../lib/server/state";
import { initialSnapshot, type AnalysisSnapshot } from "../lib/analysis";
import { demoRequest, websiteExtraction } from "./fixtures";

const post = (raw: string, type = "application/json") => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": type }, body: raw,
});

describe("audit of API input and session boundaries", () => {
  it.each([
    ["{", 400, "invalid_json"],
    ["{}", 400, "validation_failed"],
    ['{"request":42}', 400, "validation_failed"],
    ['{"request":"  "}', 400, "validation_failed"],
    [JSON.stringify({ request: "a".repeat(12_001) }), 400, "validation_failed"],
  ])("rejects invalid analysis input (%#) before the provider", async (body, status, code) => {
    const extract = vi.fn();
    const api = createApi({ guard: () => {}, secret: () => "api-audit", provider: () => ({ extract }) });
    const result = await api.analyse(post(body));
    expect(result.status).toBe(status);
    expect((await result.json()).error.code).toBe(code);
    expect(extract).not.toHaveBeenCalled();
  });

  it("requires JSON and rejects an empty client answer without calling the provider", async () => {
    const extract = vi.fn();
    const api = createApi({ guard: () => {}, secret: () => "api-audit", provider: () => ({ extract }) });
    expect((await api.analyse(post(demoRequest, "text/plain"))).status).toBe(415);
    expect((await api.clarify(post(JSON.stringify({ state: "session", questionId: "question-date", answer: "  " })))).status).toBe(400);
    expect(extract).not.toHaveBeenCalled();
  });

  it("validates signed state structure, signature and expiry before using it", () => {
    const snapshot = initialSnapshot(websiteExtraction, { id: "request", text: demoRequest, kind: "request", questionId: null });
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    try {
      const token = sealState(snapshot, "correct-secret");
      expect(openState(token, "correct-secret")).toEqual(snapshot);
      expect(() => openState(token, "different-secret")).toThrow(/invalid or has expired/);
      const incompatible = sealState({ ...snapshot, sources: null } as unknown as AnalysisSnapshot, "correct-secret");
      expect(() => openState(incompatible, "correct-secret")).toThrow(/invalid or has expired/);
      clock.mockReturnValue(1_800_000_000_000 + 12 * 60 * 60 * 1000);
      expect(() => openState(token, "correct-secret")).toThrow(/invalid or has expired/);
    } finally {
      clock.mockRestore();
    }
  });
});
