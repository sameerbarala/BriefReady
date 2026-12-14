import { AppError } from "./errors";
import type { ProviderEnvironment, ProviderId } from "./provider-config";

const minute = 60_000;
const day = 24 * 60 * minute;
const pacificDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short" });

function pacificReset(now: number) {
  const date = pacificDate.format(now);
  let first = Math.floor(now / 1000);
  let last = first + 26 * 3600;
  while (last - first > 1) {
    const midpoint = Math.floor((first + last) / 2);
    if (pacificDate.format(midpoint * 1000) === date) first = midpoint;
    else last = midpoint;
  }
  return last * 1000;
}

function limit(env: ProviderEnvironment, name: string, preset?: number) {
  const raw = env[name]?.trim();
  if (!raw) return preset;
  if (!/^\d{1,9}$/.test(raw) || Number(raw) < 1) {
    throw new AppError("provider_configuration", 503, "The site owner must configure valid provider quota limits.");
  }
  return Number(raw);
}

export function localQuotaPolicy(env: ProviderEnvironment, provider: ProviderId) {
  if (provider === "gemini") return {
    rpm: limit(env, "GEMINI_REQUESTS_PER_MINUTE", 15),
    tpm: limit(env, "GEMINI_INPUT_TOKENS_PER_MINUTE", 250_000),
    rpd: limit(env, "GEMINI_REQUESTS_PER_DAY", 500),
    dailyReset: pacificReset,
  };
  if (provider === "groq") return {
    rpm: limit(env, "GROQ_REQUESTS_PER_MINUTE"),
    tpm: limit(env, "GROQ_TOKENS_PER_MINUTE"),
    rpd: limit(env, "GROQ_REQUESTS_PER_DAY"),
    tpd: limit(env, "GROQ_TOKENS_PER_DAY"),
  };
  return {};
}

type Policy = ReturnType<typeof localQuotaPolicy>;
type Entry = { time: number; tokens: number; active: boolean };

export class LocalQuota {
  private entries: Entry[] = [];
  private dailyReset = 0;

  reserve(policy: Policy, tokens: number, now: number) {
    if (!policy.rpm && !policy.tpm && !policy.rpd && !policy.tpd) return;
    if (policy.tpm && tokens > policy.tpm || policy.tpd && tokens > policy.tpd) {
      throw new AppError("provider_token_quota", 429, "This step exceeds the configured provider token allowance.", true);
    }
    if (policy.dailyReset && this.dailyReset <= now) {
      this.pacificBucketStart = this.dailyReset || now;
      this.dailyReset = policy.dailyReset(now);
    }
    const minuteStart = now - minute;
    const dayStart = policy.dailyReset ? this.pacificBucketStart : now - day;
    const oldest = policy.rpd || policy.tpd ? Math.min(dayStart, minuteStart) : minuteStart;
    this.entries = this.entries.filter((entry) => entry.active || entry.time >= oldest);
    const recent = this.entries.filter((entry) => entry.active || entry.time > minuteStart);
    const daily = this.entries.filter((entry) => entry.active || (policy.dailyReset ? entry.time >= dayStart : entry.time > dayStart));
    const used = (entries: Entry[]) => entries.reduce((sum, entry) => sum + entry.tokens, 0);
    const requestBlocked = policy.rpm !== undefined && recent.length >= policy.rpm;
    const tokenBlocked = policy.tpm !== undefined && used(recent) + tokens > policy.tpm;
    const dailyRequestsBlocked = policy.rpd !== undefined && daily.length >= policy.rpd;
    const dailyTokensBlocked = policy.tpd !== undefined && used(daily) + tokens > policy.tpd;
    if (requestBlocked || tokenBlocked || dailyRequestsBlocked || dailyTokensBlocked) {
      const readyAt = (entries: Entry[], window: number, requests?: number, budget?: number) => {
        let remaining = used(entries);
        for (const [index, entry] of entries.entries()) {
          remaining -= entry.tokens;
          if ((requests === undefined || entries.length - index - 1 < requests) &&
              (budget === undefined || remaining + tokens <= budget)) return entry.time + window;
        }
        return 0;
      };
      const retryAt = this.entries.some((entry) => entry.active) ? 0 : Math.max(
        requestBlocked || tokenBlocked ? readyAt(recent, minute, policy.rpm, policy.tpm) : 0,
        dailyRequestsBlocked || dailyTokensBlocked
          ? policy.dailyReset ? this.dailyReset : readyAt(daily, day, policy.rpd, policy.tpd) : 0,
      );
      throw new AppError(requestBlocked || dailyRequestsBlocked ? "provider_request_quota" : "provider_token_quota",
        429, "The analysis provider has insufficient quota for this step. Try again shortly.", true,
        retryAt ? Math.ceil((retryAt - now) / 1000) : undefined);
    }
    const entry = { time: now, tokens, active: true };
    this.entries.push(entry);
    return entry;
  }

  private pacificBucketStart = 0;

  settle(entry: Entry, tokens: number | undefined) {
    entry.active = false;
    if (tokens !== undefined) entry.tokens = tokens;
  }
}
