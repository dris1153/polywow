import { LLM_PRICES, type AiMode } from './ai/ai-types';

export type OkxEnv = 'demo' | 'live';

export interface OkxCredentials {
  apiKey: string;
  apiSecret: string;
  passphrase: string;
}

export interface AppConfig {
  okxEnv: OkxEnv;
  okxRestHost: string;
  okxCredentials: Record<OkxEnv, OkxCredentials | null>;
  typesafeApiKey: string | null;
  anthropicApiKey: string | null;
  aiGateMode: AiMode;
  llmModel: string;
  aiMaxLlmCallsPerDay: number;
  aiMaxUsdPerDay: number;
  /** Risk and execution engine on scan candidates (EXECUTION=1). Off by default. */
  executionEnabled: boolean;
  dashboardPassword: string;
  sessionSecret: string;
  dataDir: string;
  port: number;
  /** Trust the last x-forwarded-for entry; only enable behind a proxy that is the sole path to the app. */
  trustProxy: boolean;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }
}

type Env = Record<string, string | undefined>;

function readCredentials(env: Env, prefix: 'OKX_DEMO' | 'OKX_LIVE'): OkxCredentials | null {
  const apiKey = env[`${prefix}_API_KEY`]?.trim();
  const apiSecret = env[`${prefix}_API_SECRET`]?.trim();
  const passphrase = env[`${prefix}_PASSPHRASE`]?.trim();
  return apiKey && apiSecret && passphrase ? { apiKey, apiSecret, passphrase } : null;
}

// Signed requests must never go to a look-alike host because of a typo or tampered env.
function isOkxHttpsHost(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'okx.com' || url.hostname.endsWith('.okx.com'));
  } catch {
    return false;
  }
}

export function loadConfig(env: Env = process.env): AppConfig {
  const problems: string[] = [];

  const okxEnv = (env.OKX_ENV?.trim() || 'demo') as OkxEnv;
  if (okxEnv !== 'demo' && okxEnv !== 'live') problems.push('OKX_ENV must be "demo" or "live"');

  const dashboardPassword = env.DASHBOARD_PASSWORD ?? '';
  if (dashboardPassword.length < 12) problems.push('DASHBOARD_PASSWORD must be at least 12 characters');

  const sessionSecret = env.SESSION_SECRET ?? '';
  if (sessionSecret.length < 32) problems.push('SESSION_SECRET must be at least 32 characters');
  if (sessionSecret && sessionSecret === dashboardPassword) problems.push('SESSION_SECRET must differ from DASHBOARD_PASSWORD');

  const port = Number(env.PORT?.trim() || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT must be an integer 1-65535');

  const okxCredentials = {
    demo: readCredentials(env, 'OKX_DEMO'),
    live: readCredentials(env, 'OKX_LIVE'),
  };
  if ((okxEnv === 'demo' || okxEnv === 'live') && !okxCredentials[okxEnv]) {
    const p = okxEnv === 'demo' ? 'OKX_DEMO' : 'OKX_LIVE';
    problems.push(`${p}_API_KEY, ${p}_API_SECRET and ${p}_PASSPHRASE are required when OKX_ENV=${okxEnv}`);
  }

  const aiGateMode = (env.AI_GATE_MODE?.trim() || 'jev+llm') as AiMode;
  if (!['off', 'jev', 'jev+llm'].includes(aiGateMode)) problems.push('AI_GATE_MODE must be "off", "jev" or "jev+llm"');
  const llmModel = env.LLM_MODEL?.trim() || 'claude-sonnet-5-5';
  if (!(llmModel in LLM_PRICES)) problems.push(`LLM_MODEL must be one of: ${Object.keys(LLM_PRICES).join(', ')}`);
  const aiMaxLlmCallsPerDay = Number(env.AI_MAX_LLM_CALLS_PER_DAY?.trim() || 100);
  if (!Number.isInteger(aiMaxLlmCallsPerDay) || aiMaxLlmCallsPerDay < 0) problems.push('AI_MAX_LLM_CALLS_PER_DAY must be a non-negative integer');
  const aiMaxUsdPerDay = Number(env.AI_MAX_USD_PER_DAY?.trim() || 3);
  if (!Number.isFinite(aiMaxUsdPerDay) || aiMaxUsdPerDay < 0) problems.push('AI_MAX_USD_PER_DAY must be a non-negative number');

  const executionEnabled = env.EXECUTION?.trim() === '1';
  // Both would trade the same demo account: position limits, halts, the reconciler and the kill switch would see each other's positions.
  if (executionEnabled && env.XS_FORWARD?.trim() === '1' && okxEnv === 'demo') problems.push('EXECUTION=1 cannot be combined with XS_FORWARD=1 on the same demo account');

  const okxRestHost = env.OKX_REST_HOST?.trim() || 'https://openapi.okx.com';
  if (!isOkxHttpsHost(okxRestHost)) problems.push('OKX_REST_HOST must be an https URL on an okx.com host');

  if (problems.length > 0) throw new ConfigError(problems);

  return Object.freeze({
    okxEnv,
    okxRestHost,
    okxCredentials,
    typesafeApiKey: env.TYPESAFE_API_KEY?.trim() || null,
    anthropicApiKey: env.ANTHROPIC_API_KEY?.trim() || null,
    aiGateMode,
    llmModel,
    aiMaxLlmCallsPerDay,
    aiMaxUsdPerDay,
    executionEnabled,
    dashboardPassword,
    sessionSecret,
    dataDir: env.DATA_DIR?.trim() || './data',
    port,
    trustProxy: env.TRUST_PROXY?.trim() === 'true',
  });
}
