import type { AIProvider } from '../services/aiProviders/types';
import { normalizeAIEndpointUrl } from '../utils/aiEndpointUrl.js';

export interface AIEndpointPreset {
  id: string;
  label: string;
  url: string;
  provider: AIProvider;
  models: string[];
  keyUrl: string;
}

export const AI_ENDPOINT_PRESETS: AIEndpointPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    url: 'https://api.openai.com/v1',
    provider: 'openai',
    models: ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6-luna', 'gpt-6.1-terra'],
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    provider: 'openai',
    models: ['gemini-3-pro-preview', 'gemini-3-flash-preview', 'gemini-pro-latest'],
    keyUrl: 'https://aistudio.google.com/app/apikey',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    url: 'https://api.deepseek.com/v1',
    provider: 'openai',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'groq',
    label: 'Groq',
    url: 'https://api.groq.com/openai/v1',
    provider: 'openai',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    keyUrl: 'https://console.groq.com/keys',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    url: 'https://integrate.api.nvidia.com/v1',
    provider: 'openai',
    models: [
      'minimaxai/minimax-m3.1-flash',
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      'nvidia/nemotron-3-ultra-550b-a55b',
    ],
    keyUrl: 'https://build.nvidia.com/explore/discover',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    url: 'https://api.mistral.ai/v1',
    provider: 'openai',
    models: ['mistral-large-latest', 'mistral-small-latest'],
    keyUrl: 'https://console.mistral.ai/api-keys',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    url: 'https://api.anthropic.com/v1',
    provider: 'anthropic',
    models: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
    keyUrl: 'https://console.anthropic.com/settings/keys',
  },
];

export const DEFAULT_AI_ENDPOINT_ID = 'nvidia';

export function getAIEndpointPreset(endpointId: string): AIEndpointPreset | undefined {
  return AI_ENDPOINT_PRESETS.find(preset => preset.id === endpointId);
}

export function getAIEndpointPresetForLegacyProvider(provider: AIProvider): AIEndpointPreset | undefined {
  return getAIEndpointPreset(provider);
}

export function getAIEndpointPresetByUrl(apiUrl: string): AIEndpointPreset | undefined {
  let normalized: string;
  try {
    normalized = normalizeAIEndpointUrl(apiUrl);
  } catch {
    return undefined;
  }
  return AI_ENDPOINT_PRESETS.find(preset => {
    try {
      return normalizeAIEndpointUrl(preset.url) === normalized;
    } catch {
      return false;
    }
  });
}

export interface ResolvedAIEndpoint {
  endpointId: string;
  endpointLabel: string;
  apiUrl: string;
  provider: AIProvider;
}

export function resolveAIEndpoint({
  apiUrl,
  endpointId,
}: {
  apiUrl?: string;
  endpointId?: string;
}): ResolvedAIEndpoint {
  const preset = apiUrl
    ? getAIEndpointPresetByUrl(apiUrl)
    : endpointId
      ? getAIEndpointPreset(endpointId)
      : undefined;
  const normalizedUrl = apiUrl
    ? normalizeAIEndpointUrl(apiUrl)
    : preset?.url;

  if (!normalizedUrl) {
    throw new Error('请选择或输入支持的 API URL。');
  }

  const matchedPreset = preset ?? getAIEndpointPresetByUrl(normalizedUrl);
  return {
    endpointId: matchedPreset?.id ?? 'custom',
    endpointLabel: matchedPreset?.label ?? '自定义端点',
    apiUrl: normalizeAIEndpointUrl(normalizedUrl),
    provider: matchedPreset?.provider ?? 'openai',
  };
}
