import { AppError } from "./errors";

export type ProviderEnvironment = Readonly<Record<string, string | undefined>>;
type ProviderId = "groq" | "openai";

const names: Record<ProviderId, string> = { groq: "GroqCloud", openai: "OpenAI" };
const defaultGroqModel = "openai/gpt-oss-120b";

function providerConfig(env: ProviderEnvironment) {
  const id = env.LLM_PROVIDER?.trim() || "groq";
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
  if (secret === env.GROQ_API_KEY?.trim() || secret === env.OPENAI_API_KEY?.trim()) return undefined;
  return secret;
}

export function providerStatus(env: ProviderEnvironment = process.env) {
  const config = providerConfig(env);
  const signingConfigured = env.NODE_ENV !== "production" || Boolean(productionSecret(env));
  return { provider: config?.id ?? null, analysisConfigured: Boolean(config?.key && config.model && signingConfigured) };
}

export function providerDisplayName(env: ProviderEnvironment = process.env) {
  const { provider } = providerStatus(env);
  return provider ? names[provider] : null;
}

export function requireProviderConfig(env: ProviderEnvironment = process.env) {
  const config = providerConfig(env);
  if (!config?.key || !config.model) {
    throw new AppError("provider_unconfigured", 503, "Live analysis is unavailable. The site owner must configure the selected AI provider.");
  }
  return { id: config.id, key: config.key, model: config.model };
}

export function stateSigningSecret(env: ProviderEnvironment = process.env) {
  if (env.NODE_ENV !== "production") {
    return env.BRIEFREADY_STATE_SECRET?.trim() || requireProviderConfig(env).key;
  }
  requireProviderConfig(env);
  const secret = productionSecret(env);
  if (!secret) {
    throw new AppError("signing_unconfigured", 503, "Live analysis is unavailable. The site owner must configure clarification signing.");
  }
  return secret;
}
