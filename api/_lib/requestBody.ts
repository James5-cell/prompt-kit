export async function readJsonBody(request: Request, maxBytes: number): Promise<
  { value: unknown } | { error: 'too-large' | 'invalid-json' }
> {
  if (Number(request.headers.get('content-length')) > maxBytes) return { error: 'too-large' };
  const reader = request.body?.getReader();
  if (!reader) return { error: 'invalid-json' };
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        return { error: 'too-large' };
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const value: unknown = JSON.parse(text + decoder.decode());
    return { value };
  } catch {
    return { error: 'invalid-json' };
  } finally {
    reader.releaseLock();
  }
}
