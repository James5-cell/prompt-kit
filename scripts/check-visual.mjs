import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const { values } = parseArgs({
  options: {
    route: { type: 'string', multiple: true },
    width: { type: 'string', multiple: true },
    out: { type: 'string', default: 'node_modules/.cache/prompt-kit/visual' },
  },
});
const output = resolve(values.out);
const widths = (values.width ?? [320, 390, 768, 1024, 1440]).map(Number);
assert(widths.every(width => Number.isInteger(width) && width >= 320), 'Use integer viewport widths of at least 320px.');
await mkdir(output, { recursive: true });

const fixtureTitle = '双语技术文档精译与术语校对';
const sample = 'Use clear terminology and retain all identifiers in the document.';
const time = Date.UTC(2026, 0, 1);
const prompts = [
  {
    id: 'visual-translation', title: fixtureTitle, category: 'translation', usageMode: 'text',
    summary: '将技术文档翻译成自然中文，保留代码、命令与术语。可在试用中粘贴一段短文，查看中英对照示例。',
    inputHint: '粘贴一段英文技术文档。', outputHint: '译文，附上术语与需要确认的歧义。',
    content: '## 翻译规则\n\n将以下技术段落翻译为中文：{{source_text}}。保留命令、文件路径和术语。',
    sampleInput: sample, sampleOutput: '### 译文\n\n使用清晰的术语，保留文档中的所有标识符。',
  },
  {
    id: 'visual-outline', title: '将研究笔记整理成文章提纲', category: 'writing', usageMode: 'text',
    summary: '保留证据和来源，把零散笔记归纳成主题、主张和待核实的问题。',
    content: '梳理以下笔记，按主题分组并标记需要核实的主张。', sampleInput: '这是一个示例。',
  },
  {
    id: 'visual-review', title: '审查代码改动与边界条件', category: 'dev', usageMode: 'external',
    summary: '结合仓库上下文审查变更，关注边界条件、错误处理和测试覆盖。',
    content: '查看变更后列出发现，包含影响范围与建议的复现步骤。',
  },
].map((prompt, index) => ({
  status: 'published', visibility: 'public', isDeleted: false, favorite: true,
  language: 'zh-TW', tagNames: ['示例工作流'], createdAt: time - index, updatedAt: time, ...prompt,
}));

const pages = [
  { route: '/', name: 'home', ready: '#root .design-card-grid > article' },
  { route: '/dashboard', name: 'dashboard', ready: '.design-card-grid > article' },
  { route: '/prompts', name: 'catalog', ready: '.prompt-card-v2' },
  { route: '/p/visual-translation', name: 'detail', ready: '.detail-title' },
  { route: '/p/missing-visual-record', name: 'detail-not-found', ready: '.detail-not-found' },
  { route: '/settings', name: 'settings', ready: '.connection-card' },
  { route: '/about', name: 'about', ready: '.about-title' },
  { route: '/skill-lab', name: 'skill-lab', ready: 'h1' },
  { route: '/dev-library', name: 'dev-library', ready: 'h1' },
  { route: '/ai-insights', name: 'ai-insights', ready: 'h1' },
  { route: '/admin', name: 'admin', ready: '.admin-section', identity: 'admin' },
  { route: '/prompts/new', name: 'editor-new', ready: '.editor-content', identity: 'admin' },
  { route: '/prompts/visual-translation', name: 'editor', ready: '.editor-content', identity: 'admin' },
  { route: '/prompts/visual-translation/run', name: 'runner', ready: '#test-input', identity: 'member' },
];

const selected = values.route
  ? values.route.map(route => {
      assert(route.startsWith('/') && !route.startsWith('//'), 'Use a local app route beginning with /.');
      return pages.find(page => page.route === route)
        ?? { route, name: route.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), ready: 'h1' };
    })
  : pages;

process.env.VITE_FIREBASE_CONFIG = JSON.stringify({ apiKey: 'YOUR_API_KEY', projectId: 'prompt-kit-visual' });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false }, clearScreen: false });
let browser;

async function seedCatalog(page, origin) {
  // Start in the same local origin before mounting the React app.
  await page.goto(`${origin}/favicon.svg`);
  await page.evaluate(async records => {
    const { db } = await import('/src/storage/db.ts');
    await db.init();
    await Promise.all(records.map(record => db.savePrompt(record)));
  }, prompts);
}

function authFixture(identity) {
  return `
    const user = { uid: 'visual-${identity}', email: '${identity}@example.test', getIdToken: async () => 'visual-fixture' };
    const noop = async () => {};
    const state = { isAuthReady: true, isAdmin: ${identity === 'admin'}, user, userEmail: user.email,
      loginWithGoogle: noop, logout: noop, refreshClaims: noop };
    export const AuthProvider = ({ children }) => children;
    export const useAuth = () => state;
  `;
}

async function capture(page, name, width, { fullPage = true, preserveScroll = false } = {}) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
  });
  if (!preserveScroll) {
    await page.evaluate(async () => {
      window.scrollTo(0, 0);
      await new Promise(requestAnimationFrame);
    });
  }
  const dimensions = await page.evaluate(() => {
    const grid = document.querySelector('.design-card-grid');
    const shell = document.querySelector('.main-content-inner');
    return {
      scrollWidth: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
      shellWidth: shell?.getBoundingClientRect().width,
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : null,
      gridLeft: grid?.getBoundingClientRect().left,
      brandLeft: document.querySelector('.brand-link')?.getBoundingClientRect().left,
      activeColor: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
      overflowing: [...document.querySelectorAll('main *')]
        .filter(element => element.getBoundingClientRect().right > innerWidth + 1)
        .slice(0, 8).map(element => element.getAttribute('class') || element.tagName),
    };
  });
  await page.screenshot({ path: resolve(output, `${name}-${width}.png`), animations: 'disabled', fullPage });
  assert(dimensions.activeColor, `${name}: design token CSS is missing`);
  assert(dimensions.scrollWidth <= dimensions.viewport + 1,
    `${name} at ${width}px overflows to ${dimensions.scrollWidth}px: ${dimensions.overflowing.join(', ')}`);
  if (dimensions.shellWidth) assert(dimensions.shellWidth <= 1296, `${name}: workspace exceeds the fixed-wide grid`);
  if (dimensions.columns !== null) {
    const expected = width < 480 ? 2 : width < 1024 ? 6 : 12;
    assert.equal(dimensions.columns, expected, `${name} at ${width}px: grid column count`);
    if (dimensions.brandLeft !== undefined) {
      assert(Math.abs(dimensions.gridLeft - dimensions.brandLeft) <= 1, `${name}: header and card grid alignment`);
    }
  }
}

try {
  await server.listen();
  assert(server.httpServer, 'Vite did not start an HTTP server.');
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  const { createDiscoveryHandler } = await server.ssrLoadModule('/api/discovery.ts');
  const template = await server.transformIndexHtml('/', await readFile('index.html', 'utf8'));
  const discovery = createDiscoveryHandler({
    template: async () => template,
    list: async () => prompts,
    detail: async id => prompts.find(prompt => prompt.id === id) ?? null,
  });
  const failures = [];
  for (const width of widths) {
    const context = await browser.newContext({
      viewport: { width, height: 900 }, reducedMotion: 'reduce', hasTouch: width < 768,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    let identity;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const detailId = url.pathname === '/p/visual-translation' ? 'visual-translation' : null;
      const view = url.pathname === '/' ? 'home' : url.pathname === '/prompts' ? 'catalog' : detailId ? 'detail' : null;
      if (view && route.request().resourceType() === 'document') {
        url.searchParams.set('view', view);
        if (detailId) url.searchParams.set('id', detailId);
        const response = await discovery(new Request(url));
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: await response.text(),
        });
      }
      if (identity && url.pathname === '/src/auth/AuthContext.tsx') {
        return route.fulfill({ contentType: 'application/javascript', body: authFixture(identity) });
      }
      if (url.pathname === '/api/admin/platform-config') return route.fulfill({ json: {} });
      if (url.pathname === '/api/ai-test') {
        const events = [
          { text: '### 译文\n\n使用清晰的术语，保留文档中的所有标识符。' },
          { metadata: { latencyMs: 120, providerUsed: 'gemini', modelUsed: 'gemini-2.5-flash', finishReason: 'stop' } },
        ];
        return route.fulfill({
          contentType: 'text/event-stream',
          body: events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n',
        });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} });
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const runtimeErrors = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    await seedCatalog(page, origin);

    for (const screen of selected) {
      try {
        identity = screen.identity;
        runtimeErrors.length = 0;
        const response = await page.goto(origin + screen.route);
        await page.locator(screen.ready).first().waitFor({ state: 'visible' });
        if (['home', 'catalog', 'detail'].includes(screen.name)) {
          assert.equal(response?.status(), 200);
          assert.equal(await page.locator('#public-preview').count(), 0, 'React replaces the initial public preview.');
          assert.equal(await page.locator('head link[rel="canonical"]').count(), 1, 'Public pages expose one canonical link.');
        }
        await capture(page, screen.name, width);

        if (screen.name === 'home') {
          await page.keyboard.press('Tab');
          assert(await page.evaluate(() => document.activeElement?.matches(':focus-visible')), 'Home has no visible keyboard focus');
          await page.locator('.prompt-summary-trial').first().click();
          await page.getByRole('dialog').waitFor();
          const overlayOnTop = await page.evaluate(() => Boolean(
            document.elementFromPoint(innerWidth - 24, innerHeight - 24)?.closest('.login-modal-overlay'),
          ));
          assert(overlayOnTop, 'Login overlay must cover the app shell.');
          const dialogBox = await page.getByRole('dialog').boundingBox();
          assert(dialogBox, 'Login dialog needs measurable bounds');
          assert(dialogBox.x >= 15 && dialogBox.x + dialogBox.width <= width - 15,
            `Login dialog needs safe horizontal margins at ${width}px`);
          await capture(page, 'login-dialog', width, { fullPage: false, preserveScroll: true });
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').waitFor({ state: 'hidden' });
        }
        if (screen.name === 'catalog') {
          const search = page.locator('.search-input');
          await search.fill('visual-catalog-missing');
          const empty = page.locator('.catalog-empty-state');
          await empty.waitFor();
          assert.equal(await empty.evaluate(element => getComputedStyle(element).gridColumnEnd), '-1',
            'Catalog empty state must span the card grid.');
          await capture(page, 'catalog-empty', width);
        }
        if (screen.name === 'editor-new') {
          const optionalToggle = page.getByRole('button', { name: /补充展示与试用信息/ });
          assert.equal(await optionalToggle.getAttribute('aria-expanded'), 'false',
            'New prompt details must be collapsed initially.');
          assert.equal(await page.locator('#prompt-summary').count(), 0,
            'Optional metadata must not crowd the initial new-prompt form.');

          await optionalToggle.click();
          await page.locator('#prompt-summary').waitFor();
          assert.equal(await optionalToggle.getAttribute('aria-expanded'), 'true',
            'Optional settings must expand on request.');
          await capture(page, 'editor-optional', width);

          await optionalToggle.click();
          await page.getByRole('button', { name: '已发布' }).click();
          assert.equal(await optionalToggle.getAttribute('aria-expanded'), 'true',
            'Publishing must reveal the required public details.');
          await page.locator('#prompt-title').fill(`Quick capture ${width}px`);
          await page.locator('#prompt-content').fill('Summarize the supplied notes.');
          await page.getByRole('button', { name: '保存' }).click();
          await page.waitForFunction(() => document.activeElement?.id === 'input-hint');
          assert((await page.getByRole('alert').innerText()).includes('发布前请补齐'),
            'Publishing should direct the author to the required public details.');
          await page.getByRole('button', { name: '草稿' }).click();
          assert.equal(await page.locator('.editor-section-core [required]').count(), 2,
            'Draft creation must require only title and content.');
        }
        if (screen.name === 'editor') {
          assert.equal(await page.getByRole('button', { name: /补充展示与试用信息/ }).getAttribute('aria-expanded'), 'true',
            'Existing prompt metadata must stay visible while editing.');
        }
        if (screen.name === 'runner') {
          const start = page.getByRole('button', { name: '開始試用' });
          await start.click();
          await page.getByRole('alert').filter({ hasText: '粘贴一段英文技术文档。' }).waitFor();
          await capture(page, 'runner-input-error', width, { fullPage: false, preserveScroll: true });
          await page.locator('#test-input').fill(sample);
          await start.click();
          await page.getByText('使用清晰的术语，保留文档中的所有标识符。', { exact: true }).waitFor();
          const replyLayout = await page.evaluate(() => {
            const reply = [...document.querySelectorAll('.chat-bubble-assistant')].at(-1)?.getBoundingClientRect();
            const composer = document.querySelector('.floating-input-deck')?.getBoundingClientRect();
            return reply && composer
              ? { replyTop: reply.top, replyBottom: reply.bottom, composerTop: composer.top, scrollY }
              : null;
          });
          assert(replyLayout, 'Trial result needs a visible assistant reply and composer');
          assert(replyLayout.replyBottom <= replyLayout.composerTop + 1,
            `Trial reply is hidden by the bottom composer at scrollY ${replyLayout.scrollY}`
            + ` (${replyLayout.replyBottom.toFixed(1)} > ${replyLayout.composerTop.toFixed(1)})`);
          await capture(page, 'runner-result', width, { fullPage: false, preserveScroll: true });
          await page.getByRole('button', { name: '查看模板' }).click();
          const template = page.getByRole('complementary', { name: '指令模板' });
          await template.waitFor();
          const main = await page.locator('.runner-workspace-main').boundingBox();
          const reference = await template.boundingBox();
          assert(width < 1024 ? reference.y < main.y : reference.x > main.x && Math.abs(reference.y - main.y) < 2,
            'Trial reference panel must stack on narrow screens and align beside the workspace on desktop.');
          await capture(page, 'runner-reference', width, { fullPage: false, preserveScroll: true });
        }
        assert.deepEqual(runtimeErrors, [], `${screen.name} browser runtime errors`);
        console.log(`✓ ${width}px ${screen.name}`);
      } catch (error) {
        failures.push(`${width}px ${screen.route}: ${error.message}`);
        console.error(failures.at(-1));
      }
    }
    await context.close();
  }
  assert(!failures.length, `${failures.length} visual checks failed. Screenshots saved to ${output}.`);
  console.log(`Screenshots saved to ${output}`);
} finally {
  await browser?.close();
  await server.close();
}
