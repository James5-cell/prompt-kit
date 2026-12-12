export type ChatRole = 'user' | 'assistant' | 'system';

export type ChatMessageItem = {
  role: ChatRole;
  content: string;
};

export type ExecuteChatOptions = {
  signal?: AbortSignal;
  idToken: string;
  promptId: string;
  templateVariables?: Record<string, string>;
  messages: ChatMessageItem[];
  onModel?: (provider: string, model: string) => void;
} & (
  | { mode: 'trial'; requestId: string; trialId?: string; onTrialId: (id: string) => void }
  | { mode: 'byok'; provider: string; apiUrl?: string; model: string; apiKey: string }
);

export type PromptRunResult = {
  text: string;
  latencyMs: number;
  providerUsed: string;
  modelUsed: string;
  finishReason?: string;
};

export async function parseSSEResponse(
  res: Response,
  fallbackProvider: string,
  fallbackModel: string,
  onChunk?: (text: string) => void
): Promise<PromptRunResult> {
  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok || !contentType.includes('text/event-stream')) {
    if (contentType.includes('application/json')) {
      const data = await res.json().catch(() => null);
      if (typeof data?.error === 'string') throw new Error(data.error);
    }
    if (res.status === 504) throw new Error('模型回應逾時，請稍後再試。');
    throw new Error('線上試用未傳回有效結果，請稍後再試。');
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('瀏覽器無法讀取模型回應，請重新整理後再試。');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let accumulatedText = '';
  const state: { metadata: Partial<PromptRunResult> | null } = { metadata: null };
  const consume = (line: string) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let parsed;
    try { parsed = JSON.parse(payload); }
    catch { throw new Error('模型回應格式異常，請重新試用。'); }
    if (parsed.error) throw new Error(String(parsed.error));
    if (typeof parsed.text === 'string') {
      accumulatedText += parsed.text;
      onChunk?.(accumulatedText);
    }
    if (parsed.metadata) state.metadata = parsed.metadata;
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) consume(line.replace(/\r$/, ''));
    }
    buffer += decoder.decode();
    if (buffer.trim()) consume(buffer.trim());
    if (!state.metadata) throw new Error('連線提前中斷，目前結果可能不完整，請重新試用。');
    if (!accumulatedText.trim()) throw new Error('模型未傳回內容，請重試或縮短輸入。');
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }

  return {
    text: accumulatedText,
    latencyMs: state.metadata?.latencyMs ?? 0,
    providerUsed: state.metadata?.providerUsed ?? fallbackProvider,
    modelUsed: state.metadata?.modelUsed ?? fallbackModel,
    finishReason: state.metadata?.finishReason,
  };
}

export async function executeChatStream(
  input: ExecuteChatOptions,
  onChunk?: (text: string) => void
): Promise<PromptRunResult> {
  const res = await fetch('/api/ai-test', {
    method: 'POST',
    signal: input.signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${input.idToken}`,
    },
    body: JSON.stringify({
      promptId: input.promptId,
      templateVariables: input.templateVariables,
      messages: input.messages,
      mode: input.mode,
      ...(input.mode === 'trial'
        ? { requestId: input.requestId, trialId: input.trialId }
        : {
            provider: input.provider,
            apiUrl: input.apiUrl,
            model: input.model,
            apiKey: input.apiKey,
          }),
    }),
  });

  const trialId = res.headers.get('X-Prompt-Kit-Trial-Id');
  if (input.mode === 'trial' && trialId) input.onTrialId(trialId);
  const providerUsed = res.headers.get('X-Prompt-Kit-Provider-Used');
  const modelUsed = res.headers.get('X-Prompt-Kit-Model-Used');
  if (providerUsed && modelUsed) input.onModel?.(providerUsed, modelUsed);
  return parseSSEResponse(res, input.mode === 'byok' ? input.provider : '', input.mode === 'byok' ? input.model : '', onChunk);
}
