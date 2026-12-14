import { afterEach, expect, it, vi } from "vitest";
import { submitAnalysis } from "../lib/client";

afterEach(() => vi.unstubAllGlobals());

it("gives recovery instructions for an edge throttle without an app JSON response", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Too Many Requests", { status: 429 })));
  const cooldown = vi.fn();
  await expect(submitAnalysis("analyse", {}, new AbortController().signal, cooldown)).rejects.toThrow(/too many requests/i);
  expect(cooldown).not.toHaveBeenCalled();
});

it("preserves the application recovery message for a provider throttle", async () => {
  const message = "GroqCloud is currently rate limited. Retry in 15 seconds.";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: { message } }, { status: 429 })));
  await expect(submitAnalysis("clarify", {}, new AbortController().signal)).rejects.toThrow(message);
});
