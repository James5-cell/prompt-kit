import { readFile } from 'node:fs/promises';
import { initDb } from './_lib/db.js';
import { PUBLIC_PROMPT_STATUSES } from '../src/utils/promptVisibility.js';
import { sanitizePublicPrompt } from '../scripts/build-seo-snapshot.mjs';
import { buildLlmFeed } from '../scripts/generate-llms.mjs';
import { buildSitemapXml } from '../scripts/generate-sitemap.mjs';
import { DEFAULT_SITE_URL, renderHome, renderNotFound, renderPromptDetail, renderPromptsIndex } from '../scripts/prerender-prompts.mjs';
import type { DiscoveryPrompt } from '../scripts/discovery-types.js';

const promptId = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,128}$/;
const listFields = ['title', 'summary', 'category', 'language', 'tagNames', 'createdAt',
  'updatedAt', 'favorite', 'status', 'visibility', 'isDeleted'];
const htmlType = 'text/html; charset=utf-8';
const availableViews = new Set(['detail', 'home', 'catalog', 'sitemap', 'index', 'full']);

function textField(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function timestamp(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
    return Number(value.toMillis()) || 0;
  }
  return 0;
}

async function readPublicPrompt(id: string): Promise<DiscoveryPrompt | null> {
  const db = initDb();
  if (!db) throw new Error('Public data store unavailable');
  const record = await db.collection('prompts').doc(id).get();
  const data = record.data();
  const metadata = sanitizePublicPrompt(id, data);
  if (!metadata || !data) return null;
  return {
    ...metadata,
    content: textField(data.content),
    usageNotes: textField(data.usageNotes),
    inputHint: textField(data.inputHint),
    outputHint: textField(data.outputHint),
  };
}

async function readPublicList(): Promise<DiscoveryPrompt[]> {
  const db = initDb();
  if (!db) throw new Error('Public data store unavailable');
  const query = await db.collection('prompts')
    .where('visibility', '==', 'public')
    .where('isDeleted', '==', false)
    .where('status', 'in', [...PUBLIC_PROMPT_STATUSES])
    .select(...listFields).get();

  return query.docs.flatMap(doc => {
    const data = doc.data();
    const metadata = sanitizePublicPrompt(doc.id, data);
    return metadata ? [{ ...metadata, createdAt: timestamp(data.createdAt), favorite: data.favorite === true }] : [];
  }).sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

type DiscoveryDependencies = {
  template: () => Promise<string>;
  detail: (id: string) => Promise<DiscoveryPrompt | null>;
  list: () => Promise<DiscoveryPrompt[]>;
};

export function createDiscoveryHandler({ template, detail, list }: DiscoveryDependencies) {
  return async function fetchDiscovery(request: Request): Promise<Response> {
    function respond(body: string, contentType: string, status = 200, cache = false) {
      return new Response(request.method === 'HEAD' ? null : body, {
        status,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
          ...(cache ? { 'Vercel-CDN-Cache-Control': 'public, s-maxage=60' } : {}),
          ...(status === 404 ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
          ...(status === 503 ? { 'Retry-After': '60' } : {}),
        },
      });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } });
    }

    const url = new URL(request.url);
    const view = url.searchParams.get('view') || '';
    if (!availableViews.has(view)) return respond('Page not found', 'text/plain; charset=utf-8', 404);

    try {
      if (view === 'detail') {
        const id = url.searchParams.get('id') || '';
        const [shell, prompt] = await Promise.all([template(), promptId.test(id) ? detail(id) : null]);
        if (!prompt) return respond(renderNotFound(shell), htmlType, 404);
        return respond(renderPromptDetail(prompt, DEFAULT_SITE_URL, shell, { includeBody: true }), htmlType);
      }

      const snapshot = { prompts: await list() };
      if (view === 'sitemap') return respond(buildSitemapXml(snapshot), 'application/xml; charset=utf-8', 200, true);
      if (view === 'index' || view === 'full') {
        return respond(buildLlmFeed(snapshot.prompts, { full: view === 'full' }), 'text/plain; charset=utf-8', 200, true);
      }

      const shell = await template();
      if (view === 'home') return respond(renderHome(snapshot, DEFAULT_SITE_URL, shell), htmlType, 200, true);
      const query = url.searchParams.get('q')?.slice(0, 200);
      const category = url.searchParams.get('category')?.slice(0, 80);
      return respond(renderPromptsIndex(snapshot, DEFAULT_SITE_URL, shell, { query, category }), htmlType, 200, !query && !category);
    } catch {
      return respond('公開資料暫時無法載入，請稍後重試。', 'text/plain; charset=utf-8', 503);
    }
  };
}

export default {
  fetch: createDiscoveryHandler({
    template: () => readFile(new URL('../dist/settings.html', import.meta.url), 'utf8'),
    detail: readPublicPrompt,
    list: readPublicList,
  }),
};
