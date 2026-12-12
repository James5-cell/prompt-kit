import { streamText } from 'ai';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { buildTrialSystem, fillTrialVariables, getTrialInputLimit, trialBudgetError, TRIAL_OUTPUT_TOKENS } from '../src/utils/trialBudget.js';
import { isPublicPrompt } from '../src/utils/promptVisibility.js';
import { FALLBACK_CONFIG } from '../src/config/aiModels.js';
import { resolveAIEndpoint, type ResolvedAIEndpoint } from '../src/config/aiEndpoints.js';
import { AI_PROVIDERS, getAIProviderOptions, getPlatformApiKey, isPlatformModel, normalizeProviderKey, resolveAIModel, type AIProvider } from './_lib/ai/providerFactory.js';
import { AIEndpointSafetyError, assertPublicAIEndpoint, createGuardedAIEndpointFetch } from './_lib/ai/guardedFetch.js';
import { reserveTrialTurn, TRIAL_TURN_LIMIT } from './_lib/ai/trialQuota.js';
import { getPlatformConfig, initDb, verifyFirebaseToken } from './_lib/db.js';
import { readJsonBody } from './_lib/requestBody.js';

const MAX_REQUEST_BYTES = 64 * 1024;
const TRIAL_HEADER = 'X-Prompt-Kit-Trial-Id';
const providerSchema = z.enum(AI_PROVIDERS);
const common = {
  promptId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(16_384),
  }).strict()).min(1).max(40),
  templateVariables: z.record(z.string(), z.string()).optional(),
};

const chatRequest = z.discriminatedUnion('mode', [
  z.object({
    ...common,
    mode: z.literal('trial'),
    trialId: z.uuid().optional(),
    requestId: z.uuid(),
  }).strict(),
  z.object({
    ...common,
    mode: z.literal('byok'),
    provider: providerSchema.optional(),
    endpointId: z.string().min(1).max(64).optional(),
    apiUrl: z.string().trim().min(1).max(2_048).optional(),
    model: z.string().regex(/^[A-Za-z0-9_./:-]{1,160}$/),
    apiKey: z.string().max(1024).transform(normalizeProviderKey).pipe(z.string().regex(/^[!-~]+$/)),
  }).strict(),
]);

function errorResponse(status: number, error: string) {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function providerFailureMessage(error: unknown): string {
  if (error instanceof AIEndpointSafetyError) return error.message;
  const message = error instanceof Error ? error.message : '';
  if (/401|unauthorized|invalid api key|incorrect api key/i.test(message)) {
    return 'API Key 无效，或当前账号没有使用这个 Model 的权限。请在模型设置中检查密钥。';
  }
  if (/404|not found|end of life|no longer available|model.*unavailable|410/i.test(message)) {
    return '所选 Model 已下架或当前账号无法使用，请更换 Model 后重试。';
  }
  if (/429|rate limit|quota/i.test(message)) {
    return '模型请求频率或额度已达上限，请稍后再试。';
  }
  return '模型暂时无法完成试用，请稍后重试。';
}

function streamReply(
  result: ReturnType<typeof streamText>,
  provider: string,
  model: string,
  start: number,
  abort: AbortController,
  recordRun: () => Promise<unknown>,
  getProviderError: () => unknown,
  trialId?: string,
) {
  const encoder = new TextEncoder();
  let cancelled = false;

  async function* events() {
    let hasText = false;
    try {
      for await (const text of result.textStream) {
        if (abort.signal.aborted) return;
        hasText ||= Boolean(text.trim());
        yield { text };
      }
      const finishReason = await result.finishReason;
      if (abort.signal.aborted) return;
      if (finishReason === 'error') {
        yield { error: providerFailureMessage(getProviderError()) };
        return;
      }
      if (finishReason === 'length' && !hasText) {
        yield { error: '模型推理额度已用尽，未产生可见回答。请缩短输入或更换 Model。' };
        return;
      }
      if (hasText) {
        await recordRun().catch(() => console.warn('[ai-test] Usage counter update failed.'));
      }
      yield { metadata: { latencyMs: Date.now() - start, providerUsed: provider, modelUsed: model, finishReason } };
    } catch (error) {
      if (!abort.signal.aborted) yield { error: providerFailureMessage(error) };
    }
  }

  const iterator = events();
  const stream = new ReadableStream({
    async pull(controller) {
      const next = await iterator.next();
      if (cancelled) return;
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(`data: ${JSON.stringify(next.value)}\n\n`));
    },
    cancel() {
      cancelled = true;
      abort.abort();
      void iterator.return(undefined);
    },
  });

  const headers = new Headers({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
    'X-Prompt-Kit-Provider-Used': provider,
    'X-Prompt-Kit-Model-Used': model,
  });
  if (trialId) headers.set(TRIAL_HEADER, trialId);
  return new Response(stream, { headers });
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS' } });
    if (request.method !== 'POST') return errorResponse(405, 'Method not allowed');

    const body = await readJsonBody(request, MAX_REQUEST_BYTES);
    if ('error' in body) {
      return body.error === 'too-large'
        ? errorResponse(413, '试用请求过大，请缩短输入。')
        : errorResponse(400, '试用参数无效，请重新加载后重试。');
    }
    const parsed = chatRequest.safeParse(body.value);
    if (!parsed.success || parsed.data.messages.at(-1)?.role !== 'user') {
      return errorResponse(400, '试用参数无效，请重新加载后重试。');
    }
    const input = parsed.data;

    const db = initDb();
    if (!db) return errorResponse(503, '试用服务暂不可用，请稍后重试。');
    const user = await verifyFirebaseToken(request.headers.get('authorization'));
    if (!user) return errorResponse(401, '请登录后再使用在线试用。');

    try {
      const promptDoc = db.collection('prompts').doc(input.promptId);
      const prompt = (await promptDoc.get()).data();
      if (!prompt || !isPublicPrompt(prompt)) return errorResponse(404, '这条指令目前未公开。');
      if (prompt.usageMode !== 'direct' && prompt.usageMode !== 'text') {
        return errorResponse(422, '此指令需要外部环境，请复制到其他 Agent 中使用。');
      }
      if (typeof prompt.content !== 'string' || !prompt.content.trim()) {
        return errorResponse(422, '此指令缺少可执行内容。');
      }
      const content = fillTrialVariables(prompt.content, input.templateVariables);
      if (content === null) return errorResponse(400, '指令变量无效，请返回详情页检查。');

      const firstInput = input.messages.find(message => message.role === 'user')!.content;
      const latestInput = input.messages.at(-1)!.content;
      const system = buildTrialSystem(content, firstInput);
      const limit = getTrialInputLimit(content);
      const budgetError = trialBudgetError(system, input.messages, limit);
      if (budgetError) return errorResponse(413, budgetError);
      if (prompt.usageMode === 'text' && /^https?:\/\/\S+$/i.test(latestInput)) {
        return errorResponse(422, '请粘贴正文，在线试用不能读取网址。');
      }

      let provider: AIProvider;
      let model: string;
      let endpoint: ResolvedAIEndpoint | undefined;
      if (input.mode === 'trial') {
        const configured = (await getPlatformConfig()) ?? FALLBACK_CONFIG;
        const selectedProvider = providerSchema.safeParse(configured.defaultProvider);
        if (!selectedProvider.success || !isPlatformModel(selectedProvider.data, configured.defaultModel)) {
          return errorResponse(503, '试用模型暂不可用，请稍后重试。');
        }
        provider = selectedProvider.data;
        model = configured.defaultModel;
      } else {
        try {
          endpoint = input.apiUrl || input.endpointId
            ? resolveAIEndpoint({ apiUrl: input.apiUrl, endpointId: input.endpointId })
            : undefined;
        } catch (error) {
          return errorResponse(400, error instanceof Error ? error.message : 'API URL 无效。');
        }
        if (endpoint && input.provider && endpoint.provider !== input.provider) {
          return errorResponse(400, 'API URL 与模型服务商不匹配。');
        }
        const inferredProvider = endpoint?.provider ?? input.provider;
        if (!inferredProvider) return errorResponse(400, '请提供 API URL 或模型服务商。');
        provider = inferredProvider;
        model = input.model;
        if (endpoint) {
          try {
            await assertPublicAIEndpoint(endpoint.apiUrl);
          } catch (error) {
            return errorResponse(400, error instanceof Error ? error.message : 'API URL 必须是可访问的公网 HTTPS 地址。');
          }
        }
      }

      const apiKey = input.mode === 'byok' ? input.apiKey : getPlatformApiKey(provider);
      if (!apiKey) return errorResponse(503, '平台试用暂未配置模型凭证。');

      const languageModel = resolveAIModel({
        provider,
        model,
        apiKey,
        baseUrl: endpoint?.apiUrl,
        ...(input.mode === 'byok' ? { fetch: createGuardedAIEndpointFetch() } : {}),
      });
      if (request.signal.aborted) return errorResponse(408, '请求已取消。');
      let trialId: string | undefined;
      if (input.mode === 'trial') {
        if (input.messages.filter(message => message.role === 'user').length > TRIAL_TURN_LIMIT) {
          return errorResponse(429, '本次免费试用已达 5 轮，请开启新试用。');
        }
        const reservation = await reserveTrialTurn(db, {
          uid: user.uid, promptRef: promptDoc, promptContent: prompt.content, usageMode: prompt.usageMode,
          trialId: input.trialId, requestId: input.requestId,
        });
        if ('reason' in reservation) {
          if (reservation.reason === 'invalid-trial') return errorResponse(409, '试用已过期，请开启新试用。');
          if (reservation.reason === 'duplicate') return errorResponse(409, '已收到这次请求，请勿重复提交。');
          if (reservation.reason === 'prompt-changed') return errorResponse(409, '指令已更新，请重新载入后试用。');
          return errorResponse(429, '本次试用或今日免费额度已用完。');
        }
        trialId = reservation.trialId;
      } else {
        const current = (await promptDoc.get()).data();
        if (!current || !isPublicPrompt(current) || current.content !== prompt.content || current.usageMode !== prompt.usageMode) {
          return errorResponse(409, '指令已更新，请重新载入后试用。');
        }
      }

      const abort = new AbortController();
      if (request.signal.aborted) return errorResponse(408, '请求已取消。');
      const start = Date.now();
      let providerError: unknown;
      const providerOptions = getAIProviderOptions(model);
      const result = streamText({
        model: languageModel,
        system,
        messages: input.messages,
        maxOutputTokens: TRIAL_OUTPUT_TOKENS,
        maxRetries: 0,
        abortSignal: AbortSignal.any([request.signal, abort.signal]),
        ...(providerOptions ? { providerOptions } : {}),
        onError: (error) => {
          providerError = error;
          console.warn('[ai-test] Provider stream failed.', { provider, model, error });
        },
      });
      return streamReply(result, provider, model, start, abort, () => promptDoc.update({
        usageCount: FieldValue.increment(1),
        lastUsedAt: FieldValue.serverTimestamp(),
      }), () => providerError, trialId);
    } catch (error) {
      if (error instanceof AIEndpointSafetyError) return errorResponse(400, error.message);
      console.warn('[ai-test] Request could not reach the provider.');
      return errorResponse(503, '试用服务暂不可用，请稍后重试。');
    }
  },
};
