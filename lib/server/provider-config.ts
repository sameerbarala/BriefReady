import { AppError } from "./errors";

export type ProviderEnvironment = Readonly<Record<string, string | undefined>>;
export type ProviderId = "groq" | "openai" | "gemini";

const names: Record<ProviderId, string> = { groq: "GroqCloud", openai: "OpenAI", gemini: "Google Gemini" };
const defaultGroqModel = "openai/gpt-oss-120b";

export const defaultGeminiModel = "gemini-3.5-flash-lite";
const geminiModelName = /^gemini-[a-z0-9][a-z0-9.-]*$/;

function providerConfig(env: ProviderEnvironment, id = env.LLM_PROVIDER?.trim() || "groq") {
  if (id === "gemini") {
    return { id, key: env.GEMINI_API_KEY?.trim(), model: env.GEMINI_MODEL?.trim() || defaultGeminiModel } as const;
  }
  if (id === "groq") {
    return { id, key: env.GROQ_API_KEY?.trim(), model: env.GROQ_MODEL?.trim() || defaultGroqModel } as const;
  }
  if (id === "openai") {
    return { id, key: env.OPENAI_API_KEY?.trim(), model: env.OPENAI_MODEL?.trim() } as const;
  }
  return null;
}

function productionSecret(env: ProviderEnvironment) {
  const secret = env.BRIEFREADY_STATE_SECRET?.trim();
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) return undefined;
  if ([env.GROQ_API_KEY, env.OPENAI_API_KEY, env.GEMINI_API_KEY].some((key) => secret === key?.trim())) return undefined;
  return secret;
}

export function providerStatus(env: ProviderEnvironment = process.env) {
  const config = providerConfig(env);
  const signingConfigured = env.NODE_ENV !== "production" || Boolean(productionSecret(env));
  const geminiConfigured = config?.id !== "gemini" || (geminiEligible(env) && geminiModelName.test(config.model));
  return { provider: config?.id ?? null, analysisConfigured: Boolean(config?.key && config.model && signingConfigured && geminiConfigured) };
}

export function providerDisplayName(env: ProviderEnvironment = process.env) {
  const { provider } = providerStatus(env);
  if (!provider || provider === "gemini" && !geminiEligible(env)) return null;
  return provider === "gemini" && fallbackProviderConfig(env)
    ? "Google Gemini or, when fallback is used, GroqCloud" : names[provider];
}

function geminiEligible(env: ProviderEnvironment) {
  return env.GEMINI_ELIGIBILITY_CONFIRMED === "true";
}

export function fallbackProviderConfig(env: ProviderEnvironment) {
  if (env.LLM_FALLBACK_ENABLED !== "true" || (env.LLM_FALLBACK_PROVIDER?.trim() || "groq") !== "groq") return;
  const config = providerConfig(env, "groq");
  if (config?.id === "groq" && config.key) return { ...config, key: config.key };
}

export function requireProviderConfig(env: ProviderEnvironment = process.env) {
  const config = providerConfig(env);
  if (!config?.key || !config.model) {
    throw new AppError("provider_unconfigured", 503, "Live analysis is unavailable. The site owner must configure the selected AI provider.");
  }
  if (config.id === "gemini" && !geminiEligible(env)) {
    throw new AppError("provider_ineligible", 503, "Gemini analysis is unavailable on this deployment.");
  }
  if (config.id === "gemini" && !geminiModelName.test(config.model)) {
    throw new AppError("provider_configuration", 503, "The site owner must configure a valid Gemini model.");
  }
  return { id: config.id, key: config.key, model: config.model };
}

export function stateSigningSecret(env: ProviderEnvironment = process.env) {
  if (env.NODE_ENV !== "production") {
    return env.BRIEFREADY_STATE_SECRET?.trim() || requireProviderConfig(env).key;
  }
  const secret = productionSecret(env);
  if (!secret) {
    requireProviderConfig(env);
    throw new AppError("signing_unconfigured", 503, "Live analysis is unavailable. The site owner must configure clarification signing.");
  }
  return secret;
}
