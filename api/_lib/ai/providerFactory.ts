import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAnthropic } from '@ai-sdk/anthropic';
import type { LanguageModel } from 'ai';
import { SUPPORTED_MODELS } from '../../../src/config/aiModels.js';

export const AI_PROVIDERS = ['gemini', 'openai', 'nvidia', 'anthropic', 'groq', 'deepseek'] as const;
export type AIProvider = typeof AI_PROVIDERS[number];

export function isPlatformModel(provider: unknown, model: unknown): boolean {
  return SUPPORTED_MODELS.some(candidate => candidate.provider === provider && candidate.id === model);
}

export function getAIProviderOptions(model: string) {
  if (model === 'minimaxai/minimax-m3.1-flash') {
    return { openai: { reasoningEffort: 'none' as const } };
  }
}

export function normalizeProviderKey(key: string): string {
  return key.trim().replace(/^['"]|['"]$/g, '').trim();
}

export function getPlatformApiKey(provider: AIProvider): string {
  const keys: Record<AIProvider, string | undefined> = {
    gemini: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    openai: process.env.OPENAI_API_KEY,
    nvidia: [process.env.NVIDIA_API_KEY_1, process.env.NVIDIA_API_KEY, process.env.NVIDIA_API_KEY_2]
      .find(key => key && normalizeProviderKey(key)),
    anthropic: process.env.ANTHROPIC_API_KEY,
    groq: process.env.GROQ_API_KEY,
    deepseek: process.env.DEEPSEEK_API_KEY,
  };
  return normalizeProviderKey(keys[provider] ?? '');
}

export function resolveAIModel({ provider, model, apiKey, baseUrl, fetch }: {
  provider: AIProvider;
  model: string;
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
}): LanguageModel {
  if (!apiKey || !model) throw new Error('Provider key and model are required.');
  const normalizedBaseUrl = baseUrl?.replace(/\/+$/, '');
  switch (provider) {
    case 'gemini':
      return createGoogleGenerativeAI({ apiKey })(model);
    case 'anthropic':
      return createAnthropic({
        apiKey,
        ...(normalizedBaseUrl ? { baseURL: normalizedBaseUrl } : {}),
        ...(fetch ? { fetch } : {}),
      })(model);
    case 'nvidia':
      return createOpenAI({
        baseURL: normalizedBaseUrl || 'https://integrate.api.nvidia.com/v1',
        apiKey,
        ...(fetch ? { fetch } : {}),
      }).chat(model);
    case 'groq':
      return createOpenAI({
        baseURL: normalizedBaseUrl || 'https://api.groq.com/openai/v1',
        apiKey,
        ...(fetch ? { fetch } : {}),
      }).chat(model);
    case 'deepseek':
      return createOpenAI({
        baseURL: normalizedBaseUrl || 'https://api.deepseek.com/v1',
        apiKey,
        ...(fetch ? { fetch } : {}),
      }).chat(model);
    case 'openai':
      return createOpenAI({
        ...(normalizedBaseUrl ? { baseURL: normalizedBaseUrl } : {}),
        apiKey,
        ...(fetch ? { fetch } : {}),
      }).chat(model);
  }
}
