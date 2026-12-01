import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config';
import { AiReviewStore } from '../db/ai-review-store';
import { AiGate, defaultGateThresholds } from './ai-gate';
import { createJevClient } from './jev-gate-client';
import { createAnthropicApi, createLlmClient } from './llm-review-client';

export interface AiService {
  gate: AiGate;
  store: AiReviewStore;
}

/** A missing API key does not stop the app: the gate then rejects every candidate with AI_NOT_CONFIGURED. */
export function createAiService(config: AppConfig, db: DatabaseSync): AiService {
  const store = new AiReviewStore(db);
  const gate = new AiGate({
    store,
    config: { mode: config.aiGateMode, llmModel: config.llmModel, maxLlmCallsPerDay: config.aiMaxLlmCallsPerDay, maxUsdPerDay: config.aiMaxUsdPerDay, ...defaultGateThresholds },
    jev: config.typesafeApiKey ? createJevClient(config.typesafeApiKey) : null,
    llm: config.anthropicApiKey ? createLlmClient(config.llmModel, createAnthropicApi(config.anthropicApiKey)) : null,
  });
  return { gate, store };
}
