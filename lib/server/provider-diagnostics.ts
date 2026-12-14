import { AppError } from "./errors";

import { retryAfterSeconds } from "../retry-after";

function resetSeconds(value: string | null) {
  if (!value || value.length > 40 || !/^(?:\d+(?:\.\d+)?(?:ms|s|m|h|d))+$/.test(value)) return undefined;
  const units = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400 } as const;
  const seconds = [...value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)]
    .reduce((total, [, amount, unit]) => total + Number(amount) * units[unit as keyof typeof units], 0);
  return seconds <= 999_999_999 ? Math.ceil(seconds) : undefined;
}

export function rateLimits(headers: Headers, groq: boolean) {
  const count = (name: string) => {
    const value = headers.get(name);
    return value && /^\d{1,9}$/.test(value) ? Number(value) : undefined;
  };
  return {
    retryAfter: retryAfterSeconds(headers.get("retry-after")),
    limitRequests: count("x-ratelimit-limit-requests"),
    limitTokens: count("x-ratelimit-limit-tokens"),
    remainingRequests: count("x-ratelimit-remaining-requests"),
    remainingTokens: count("x-ratelimit-remaining-tokens"),
    resetRequestsSeconds: groq ? resetSeconds(headers.get("x-ratelimit-reset-requests")) : undefined,
    resetTokensSeconds: groq ? resetSeconds(headers.get("x-ratelimit-reset-tokens")) : undefined,
  };
}

export function quotaFailure(limits: ReturnType<typeof rateLimits>, groq: boolean) {
  const requests = groq && limits.remainingRequests === 0;
  const tokens = groq && limits.remainingTokens === 0;
  const reset = Math.max(requests ? limits.resetRequestsSeconds ?? 0 : 0, tokens ? limits.resetTokensSeconds ?? 0 : 0);
  return new AppError(
    requests && !tokens ? "provider_request_quota" : tokens && !requests ? "provider_token_quota" : "provider_rate_limit",
    429, "The analysis provider reached a usage limit.", true, limits.retryAfter ?? (reset || undefined),
  );
}
