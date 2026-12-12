import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = (path) => new URL(`../${path}`, import.meta.url);
const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;

async function compiled(path, imports = {}) {
  const code = await readFile(source(path), 'utf8');
  let output = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  for (const [specifier, replacement] of Object.entries(imports)) {
    output = output.replaceAll(`'${specifier}'`, JSON.stringify(replacement));
  }
  return moduleUrl(output);
}

const firestoreMock = moduleUrl(`
  export const Timestamp = { fromMillis: value => ({toMillis: () => value}) };
  export const FieldValue = { increment: value => value, serverTimestamp: () => 123 };
`);

const services = moduleUrl(`
  export const state = { documents: new Map(), dispatches: [], generated: [], usageWrites: 0, visible: true,
    unavailable: false, hideOnReservation: false, hideOnRead: 0, reads: 0, emptyLength: false };
  const snapshot = (id) => ({
    get exists() { return state.documents.has(id); },
    get: name => state.documents.get(id)?.[name],
  });
  const prompt = () => ({ data: () => ({title: 'Fixture', status: 'published',
    visibility: state.visible ? 'public' : 'private', isDeleted: false,
    usageMode: 'text', content: 'Summarize the supplied sample.'}) });
  let pending = Promise.resolve();
  const db = {
    collection: name => ({
      doc: id => name === 'prompts' ? {
        id,
        get: async () => {
          if (++state.reads === state.hideOnRead) state.visible = false;
          return prompt();
        },
        update: async () => { state.usageWrites++; },
      } : name + '/' + id,
    }),
    runTransaction: (decide) => {
      const outcome = pending.then(async () => {
        if (state.unavailable) throw new Error('quota store unavailable');
        if (state.hideOnReservation) state.visible = false;
        const writes = new Map();
        const value = await decide({
          getAll: async (...refs) => refs.map(ref => typeof ref === 'string' ? snapshot(ref) : prompt()),
          set: (id, data) => writes.set(id, data),
          create: (id, data) => writes.set(id, data),
        });
        for (const [id, doc] of writes) state.documents.set(id, doc);
        return value;
      });
      pending = outcome.catch(() => {});
      return outcome;
    },
  };
  export const initDb = () => db;
  export const verifyFirebaseToken = async (header) =>
    /^Bearer fixture-[a-z]+$/.test(header || '') ? { uid: header.slice(7) } : null;
  export const getPlatformConfig = async () => ({ defaultProvider: 'gemini', defaultModel: 'fixture-model' });
  export const AI_PROVIDERS = ['gemini', 'openai', 'nvidia'];
  export const getPlatformApiKey = () => 'fixture-platform-key';
  export const isPlatformModel = (provider, model) => provider === 'gemini' && model === 'fixture-model';
  export const normalizeProviderKey = key => key.trim().replace(/^['"]|['"]$/g, '').trim();
  export const resolveAIModel = (options) => options;
  export const getAIProviderOptions = model =>
    model === 'minimaxai/minimax-m3.1-flash'
      ? { openai: { reasoningEffort: 'none' } }
      : undefined;
  export const generateText = async options => {
    state.generated.push(options);
    return { text: 'OK', finishReason: 'stop' };
  };
  export const streamText = options => {
    state.dispatches.push(options);
    return {
      textStream: state.emptyLength
        ? (async function* () {})()
        : (async function* () { yield 'fixture output'; })(),
      finishReason: Promise.resolve(state.emptyLength ? 'length' : 'stop'),
    };
  };
`);

const visibility = await compiled('src/utils/promptVisibility.ts');
const aiEndpointUrl = await compiled('src/utils/aiEndpointUrl.ts');
const aiEndpoints = await compiled('src/config/aiEndpoints.ts', {
  '../utils/aiEndpointUrl.js': aiEndpointUrl,
});
const endpointGuard = moduleUrl(`
  export class AIEndpointSafetyError extends Error {}
  export const assertPublicAIEndpoint = async value => new URL(value);
  export const createGuardedAIEndpointFetch = () => fetch;
`);
const quota = await compiled('api/_lib/ai/trialQuota.ts', {
  'firebase-admin/firestore': firestoreMock,
  '../../../src/utils/promptVisibility.js': visibility,
});
const handlerUrl = await compiled('api/ai-test.ts', {
  ai: services,
  'firebase-admin/firestore': firestoreMock,
  zod: import.meta.resolve('zod'),
  '../src/utils/trialBudget.js': await compiled('src/utils/trialBudget.ts'),
  '../src/utils/promptVisibility.js': visibility,
  '../src/config/aiModels.js': await compiled('src/config/aiModels.ts'),
  '../src/config/aiEndpoints.js': aiEndpoints,
  './_lib/ai/guardedFetch.js': endpointGuard,
  './_lib/ai/providerFactory.js': services,
  './_lib/ai/trialQuota.js': quota,
  './_lib/db.js': services,
  './_lib/requestBody.js': await compiled('api/_lib/requestBody.ts'),
});
const { default: handler } = await import(handlerUrl);
const { state } = await import(services);
const { default: catchAll } = await import(await compiled('api/nvidia/[...path].ts'));
const connectionTestUrl = await compiled('api/ai-connection-test.ts', {
  ai: services,
  zod: import.meta.resolve('zod'),
  '../src/config/aiEndpoints.js': aiEndpoints,
  './_lib/ai/guardedFetch.js': endpointGuard,
  './_lib/ai/providerFactory.js': services,
  './_lib/db.js': services,
  './_lib/requestBody.js': await compiled('api/_lib/requestBody.ts'),
});
const { default: connectionTest } = await import(connectionTestUrl);
const guardedFetch = await import(await compiled('api/_lib/ai/guardedFetch.ts', {
  '../../../src/utils/aiEndpointUrl.js': aiEndpointUrl,
}));

const userMessage = { role: 'user', content: 'Short sample text.' };
const body = (overrides = {}) => ({ mode: 'trial', promptId: 'fixture', requestId: randomUUID(), messages: [userMessage], ...overrides });
const token = 'Bearer fixture-alice';
const invoke = (value, authorization = token) => handler.fetch(new Request('https://example.invalid/api/ai-test', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
  body: JSON.stringify(value),
}));

process.env.PROMPT_KIT_ACCOUNT_DAILY_TURNS = '6';
process.env.PROMPT_KIT_PLATFORM_DAILY_TURNS = '8';
try {
  assert.equal(catchAll.fetch().status, 404);
  assert.equal((await invoke(body(), '')).status, 401);
  assert.equal((await invoke(body({ promptId: undefined }))).status, 400);
  assert.equal((await invoke(body({ messages: [{ role: 'system', content: 'Fixture' }, userMessage] }))).status, 400);
  assert.equal((await invoke(body({ messages: [{ role: 'user', content: 'x'.repeat(70_000) }] }))).status, 413);
  assert.equal((await invoke({ ...body(), mode: 'byok', requestId: undefined, provider: 'openai',
    model: 'fixture-model', apiKey: ' " " ' })).status, 400);
  state.visible = false;
  assert.equal((await invoke(body())).status, 404);
  state.visible = true;
  state.unavailable = true;
  assert.equal((await invoke(body())).status, 503);
  state.unavailable = false;

  state.hideOnReservation = true;
  assert.equal((await invoke(body())).status, 409);
  state.hideOnReservation = false;
  state.visible = true;
  state.hideOnRead = state.reads + 2;
  assert.equal((await invoke({ mode: 'byok', promptId: 'fixture', provider: 'openai',
    model: 'fixture-model', apiKey: 'fixture-user-key', messages: [userMessage] })).status, 409);
  state.hideOnRead = 0;
  state.visible = true;
  assert.equal((await invoke({ mode: 'byok', promptId: 'fixture', provider: 'openai', endpointId: 'anthropic',
    model: 'fixture-model', apiKey: 'fixture-user-key', messages: [userMessage] })).status, 400);
  assert.equal(state.dispatches.length, 0);

  const request = body();
  const first = await invoke(request);
  assert.equal(first.status, 200);
  assert.match(await first.text(), /fixture output/);
  const trialId = first.headers.get('X-Prompt-Kit-Trial-Id');
  assert.ok(trialId);
  assert.equal((await invoke(request)).status, 409);
  assert.equal((await invoke(body({ trialId }), 'Bearer fixture-bob')).status, 409);
  assert.equal((await invoke(body({ trialId, promptId: 'other-fixture' }))).status, 409);

  const concurrent = await Promise.all(Array.from({ length: 8 }, () => invoke(body({ trialId }))));
  assert.equal(concurrent.filter(response => response.status === 200).length, 4);
  assert.equal(concurrent.filter(response => response.status === 429).length, 4);
  await Promise.all(concurrent.map(response => response.text()));
  const reset = await invoke(body());
  assert.equal(reset.status, 200);
  await reset.text();
  assert.equal((await invoke(body())).status, 429);
  for (const identity of ['Bearer fixture-bob', 'Bearer fixture-charlie']) {
    const response = await invoke(body(), identity);
    assert.equal(response.status, 200);
    await response.text();
  }
  assert.equal((await invoke(body(), 'Bearer fixture-dana')).status, 429);

  const byok = await invoke({
    mode: 'byok', promptId: 'fixture', provider: 'openai', model: 'fixture-model',
    apiKey: 'fixture-user-key', messages: [userMessage],
  });
  assert.equal(byok.status, 200);
  assert.equal(byok.headers.get('X-Prompt-Kit-Trial-Id'), null);
  await byok.text();
  assert.equal(state.dispatches.length, 9);
  assert.equal(state.dispatches.at(-1).model.apiKey, 'fixture-user-key');
  assert.equal(state.dispatches[0].model.apiKey, 'fixture-platform-key');
  assert.equal(state.usageWrites, 9);
  assert.equal(state.dispatches[0].maxRetries, 0);

  state.emptyLength = true;
  const emptyLength = await invoke({
    mode: 'byok', promptId: 'fixture', provider: 'openai', model: 'fixture-model',
    apiKey: 'fixture-user-key', messages: [userMessage],
  });
  assert.equal(emptyLength.status, 200);
  assert.match(await emptyLength.text(), /模型推理额度已用尽/);
  state.emptyLength = false;

  const minimaxByok = await invoke({
    mode: 'byok', promptId: 'fixture', provider: 'nvidia',
    model: 'minimaxai/minimax-m3.1-flash', apiKey: 'fixture-user-key',
    messages: [userMessage],
  });
  assert.equal(minimaxByok.status, 200);
  await minimaxByok.text();
  assert.deepEqual(state.dispatches.at(-1).providerOptions, {
    openai: { reasoningEffort: 'none' },
  });

  const customByok = await invoke({
    mode: 'byok', promptId: 'fixture', provider: 'openai', apiUrl: 'https://llm.example.com/v1',
    model: 'fixture-custom-model', apiKey: 'fixture-user-key', messages: [userMessage],
  });
  assert.equal(customByok.status, 200);
  await customByok.text();
  assert.equal(state.dispatches.at(-1).model.baseUrl, 'https://llm.example.com/v1');
  assert.equal(state.dispatches.at(-1).model.provider, 'openai');
  assert.equal(typeof state.dispatches.at(-1).model.fetch, 'function');

  const connectionRequest = (overrides = {}, authorization = token) => connectionTest.fetch(new Request('https://example.invalid/api/ai-connection-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
    body: JSON.stringify({
      endpointId: 'nvidia',
      model: 'nvidia/fixture-model',
      apiKey: 'fixture-user-key',
      ...overrides,
    }),
  }));
  assert.equal((await connectionRequest({}, '')).status, 401);
  assert.equal((await connectionRequest({ endpointId: 'unknown' })).status, 400);
  assert.equal((await connectionRequest({ endpointId: undefined, apiUrl: 'http://llm.example.com/v1' })).status, 400);
  assert.equal((await connectionRequest({ endpointId: undefined, apiUrl: 'https://127.0.0.1/v1' })).status, 400);
  const connectionSuccess = await connectionRequest();
  assert.equal(connectionSuccess.status, 200);
  assert.deepEqual(await connectionSuccess.json(), { ok: true, text: 'OK' });
  assert.equal(state.generated.at(-1).model.provider, 'openai');
  assert.equal(state.generated.at(-1).model.baseUrl, 'https://integrate.api.nvidia.com/v1');
  assert.equal(typeof state.generated.at(-1).model.fetch, 'function');
  const minimaxConnection = await connectionRequest({
    model: 'minimaxai/minimax-m3.1-flash',
  });
  assert.equal(minimaxConnection.status, 200);
  await minimaxConnection.json();
  assert.deepEqual(state.generated.at(-1).providerOptions, {
    openai: { reasoningEffort: 'none' },
  });
  const customConnection = await connectionRequest({
    endpointId: undefined,
    apiUrl: 'https://llm.example.com/v1',
  });
  assert.equal(customConnection.status, 200);
  await customConnection.json();
  assert.equal(state.generated.at(-1).model.provider, 'openai');
  assert.equal(state.generated.at(-1).model.baseUrl, 'https://llm.example.com/v1');
  const anthropicConnection = await connectionRequest({
    endpointId: undefined,
    apiUrl: 'https://api.anthropic.com/v1',
  });
  assert.equal(anthropicConnection.status, 200);
  await anthropicConnection.json();
  assert.equal(state.generated.at(-1).model.provider, 'anthropic');

  await assert.rejects(guardedFetch.assertPublicAIEndpoint('http://llm.example.com/v1'), /HTTPS/);
  await assert.rejects(guardedFetch.assertPublicAIEndpoint('https://localhost/v1'), /公网/);
  await assert.rejects(guardedFetch.assertPublicAIEndpoint('https://127.0.0.1/v1'), /公网/);
  await assert.rejects(guardedFetch.assertPublicAIEndpoint('https://[::1]/v1'), /公网/);
  await assert.rejects(guardedFetch.assertPublicAIEndpoint('https://192.0.2.1/v1'), /公网/);
  await assert.rejects(guardedFetch.assertPublicAIEndpoint('https://user@example.com/v1'), /账号/);

  const cancellable = await invoke({
    mode: 'byok', promptId: 'fixture', provider: 'openai', model: 'fixture-model',
    apiKey: 'fixture-user-key', messages: [userMessage],
  });
  const reader = cancellable.body.getReader();
  await reader.cancel();
  assert.equal(state.dispatches.at(-1).abortSignal.aborted, true);
  assert.equal(state.usageWrites, 11);

  console.log('Passed mocked boundaries: Firebase login, visibility, bounded request, BYOK, custom URLs, SSRF rejection, quota failure, replay, trial ownership, concurrent turn, account and platform limits.');
} finally {
  delete process.env.PROMPT_KIT_ACCOUNT_DAILY_TURNS;
  delete process.env.PROMPT_KIT_PLATFORM_DAILY_TURNS;
}
