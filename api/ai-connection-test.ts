import { generateText } from 'ai';
import { z } from 'zod';
import { getAIEndpointPreset } from '../src/config/aiEndpoints.js';
import { initDb, verifyFirebaseToken } from './_lib/db.js';
import { normalizeProviderKey, resolveAIModel } from './_lib/ai/providerFactory.js';
import { readJsonBody } from './_lib/requestBody.js';

const requestSchema = z.object({
  endpointId: z.string().min(1).max(64),
  model: z.string().regex(/^[A-Za-z0-9_./:-]{1,160}$/),
  apiKey: z.string().max(1024).transform(normalizeProviderKey).pipe(z.string().regex(/^[!-~]+$/)),
}).strict();

function errorResponse(status: number, error: string) {
  return Response.json({ error }, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function providerFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/401|unauthorized|invalid api key|incorrect api key/i.test(message)) {
    return 'API Key 无效，或当前账号没有使用这个 Model 的权限。';
  }
  if (/404|not found|end of life|no longer available|model.*unavailable/i.test(message)) {
    return 'Model 不存在、已下架，或当前账号无法使用。请更换 Model 后重试。';
  }
  if (/429|rate limit|quota/i.test(message)) {
    return '请求频率或额度已达上限，请稍后再试。';
  }
  return '连接失败，请检查 API URL、API Key 与 Model。';
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS' } });
    }
    if (request.method !== 'POST') return errorResponse(405, 'Method not allowed');

    const body = await readJsonBody(request, 8 * 1024);
    if ('error' in body) return errorResponse(400, '连接参数无效。');
    const parsed = requestSchema.safeParse(body.value);
    if (!parsed.success) return errorResponse(400, '连接参数无效。');

    if (!initDb()) return errorResponse(503, '连接测试服务暂不可用。');
    const user = await verifyFirebaseToken(request.headers.get('authorization'));
    if (!user) return errorResponse(401, '请登录后再测试连接。');

    const preset = getAIEndpointPreset(parsed.data.endpointId);
    if (!preset) return errorResponse(400, '请选择支持的 API URL。');

    try {
      const result = await generateText({
        model: resolveAIModel({
          provider: preset.provider,
          model: parsed.data.model,
          apiKey: parsed.data.apiKey,
          baseUrl: preset.url,
        }),
        messages: [{ role: 'user', content: 'Reply with only OK.' }],
        maxOutputTokens: 256,
        maxRetries: 0,
      });
      if (!result.text.trim()) return errorResponse(502, 'Model 没有返回内容，请更换 Model 后重试。');
      return Response.json({
        ok: true,
        text: result.text.trim(),
      }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      console.warn('[ai-connection-test] Provider request failed.', {
        endpointId: parsed.data.endpointId,
        model: parsed.data.model,
      });
      return errorResponse(502, providerFailureMessage(error));
    }
  },
};
