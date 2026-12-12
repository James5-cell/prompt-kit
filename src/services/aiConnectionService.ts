import {
  DEFAULT_AI_ENDPOINT_ID,
  getAIEndpointPresetForLegacyProvider,
  resolveAIEndpoint,
} from '../config/aiEndpoints';
import type { AIProvider } from './aiProviders/types';
import { db } from '../storage/db';

const CONNECTION_SETTING_KEY = 'personalAIConnection';
const LEGACY_PROVIDERS: AIProvider[] = ['gemini', 'openai', 'nvidia', 'anthropic', 'groq', 'deepseek'];

export interface AIConnectionConfig {
  endpointId: string;
  endpointLabel: string;
  apiUrl: string;
  provider: AIProvider;
  apiKey: string;
  model: string;
}

export interface AIConnectionTestResult {
  ok: boolean;
  text?: string;
  error?: string;
}

function normalizeConfig(value: unknown): AIConnectionConfig | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<AIConnectionConfig>;
  if (typeof candidate.apiKey !== 'string' || !candidate.apiKey.trim()) return null;
  if (typeof candidate.model !== 'string' || !candidate.model.trim()) return null;
  let endpoint: ReturnType<typeof resolveAIEndpoint>;
  try {
    endpoint = resolveAIEndpoint({
      apiUrl: typeof candidate.apiUrl === 'string' ? candidate.apiUrl : undefined,
      endpointId: typeof candidate.endpointId === 'string' ? candidate.endpointId : undefined,
    });
  } catch {
    return null;
  }
  return {
    ...endpoint,
    apiKey: candidate.apiKey.trim(),
    model: candidate.model.trim(),
  };
}

class AIConnectionService {
  async load(): Promise<AIConnectionConfig | null> {
    await db.init();
    const saved = normalizeConfig(await db.getSetting(CONNECTION_SETTING_KEY));
    if (saved) return saved;
    return this.loadLegacyConnection();
  }

  async save(config: Pick<AIConnectionConfig, 'apiUrl' | 'apiKey' | 'model'>): Promise<AIConnectionConfig> {
    const endpoint = resolveAIEndpoint({ apiUrl: config.apiUrl });
    const nextConfig: AIConnectionConfig = {
      ...endpoint,
      apiKey: config.apiKey.trim(),
      model: config.model.trim(),
    };
    if (!nextConfig.apiKey) throw new Error('请输入 API Key。');
    if (!nextConfig.model) throw new Error('请输入 Model。');

    await db.saveSetting(CONNECTION_SETTING_KEY, nextConfig);
    await Promise.all([
      db.saveSetting('defaultAIProvider', nextConfig.provider),
      db.saveSetting('defaultAIModel', nextConfig.model),
    ]);
    return nextConfig;
  }

  async test(config: AIConnectionConfig, idToken: string): Promise<AIConnectionTestResult> {
    const response = await fetch('/api/ai-connection-test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        apiUrl: config.apiUrl,
        model: config.model,
        apiKey: config.apiKey,
      }),
    });

    const payload = await response.json().catch(() => null) as { text?: string; error?: string } | null;
    if (!response.ok) {
      return {
        ok: false,
        error: payload?.error || '连接测试失败，请检查 URL、API Key 与 Model。',
      };
    }
    return { ok: true, text: payload?.text || '' };
  }

  async remove(): Promise<void> {
    await Promise.all([
      db.deleteSetting(CONNECTION_SETTING_KEY),
      db.deleteSetting('defaultAIProvider'),
      db.deleteSetting('defaultAIModel'),
      ...LEGACY_PROVIDERS.map(provider => db.deleteSetting(`${provider}ApiKey`)),
    ]);
  }

  getDefaultEndpointId(): string {
    return DEFAULT_AI_ENDPOINT_ID;
  }

  private async loadLegacyConnection(): Promise<AIConnectionConfig | null> {
    const preferred = await db.getSetting('defaultAIProvider') as AIProvider | null;
    const providers = preferred
      ? [preferred, ...LEGACY_PROVIDERS.filter(provider => provider !== preferred)]
      : LEGACY_PROVIDERS;

    for (const provider of providers) {
      const apiKey = (await db.getSetting(`${provider}ApiKey`))?.trim();
      if (!apiKey) continue;
      const preset = getAIEndpointPresetForLegacyProvider(provider);
      if (!preset) continue;
      const model = (await db.getSetting('defaultAIModel'))?.trim() || preset.models[0] || '';
      if (!model) continue;
      return {
        ...resolveAIEndpoint({ apiUrl: preset.url }),
        apiKey,
        model,
      };
    }
    return null;
  }
}

export const aiConnectionService = new AIConnectionService();
