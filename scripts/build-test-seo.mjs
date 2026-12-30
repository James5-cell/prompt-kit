import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { join } from 'node:path';
import {
  buildSeoSnapshot,
  createEmptySeoSnapshot,
  createSeoSnapshot,
  isStrictSeoBuild,
  isPublicPromptRecord,
  sanitizePublicPrompt,
  writeSeoSnapshot,
} from './build-seo-snapshot.mjs';
import { writeFirebaseStaticResponse } from './build-firebase-static.mjs';
import { generateSitemap } from './generate-sitemap.mjs';
import {
  parseMigrationMode,
  planPublicPromptBackfill,
  readMigrationPlan,
  writeMigrationPlan,
} from './migrate-public-prompt-fields.mjs';
import { prerenderFromSnapshot } from './prerender-prompts.mjs';
import { writeLlmFeeds } from './generate-llms.mjs';

const CONTENT_SENTINEL = 'PRIVATE_PROMPT_CONTENT_MUST_NOT_BE_EMBEDDED';
const templateHtml = `<!doctype html>
<html lang="zh-Hant">
  <head>
    <title>Prompt Kit</title>
    <meta name="description" content="Root description" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="https://www.205011.xyz/" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="Prompt Kit" />
    <meta property="og:description" content="Root description" />
    <meta property="og:url" content="https://www.205011.xyz/" />
    <meta property="og:image" content="https://www.205011.xyz/og-image.png" />
    <meta property="og:image:secure_url" content="https://www.205011.xyz/og-image.png" />
    <meta property="og:image:alt" content="Prompt Kit" />
    <meta name="twitter:title" content="Prompt Kit" />
    <meta name="twitter:description" content="Root description" />
    <meta name="twitter:image" content="https://www.205011.xyz/og-image.png" />
    <meta name="twitter:image:alt" content="Prompt Kit" />
    <script type="application/ld+json">{"@type":"WebSite"}</script>
  </head>
  <body>
    <div id="root"></div>
    <noscript><p>Root fallback</p></noscript>
  </body>
</html>`;

const validDocuments = [
  {
    id: 'published-one',
    data: {
      title: 'Published One',
      summary: 'A public summary for a published prompt.',
      content: CONTENT_SENTINEL,
      category: 'Writing',
      language: 'en',
      tagNames: ['SEO', 'Writing'],
      updatedAt: 1_750_000_000_000,
      status: 'published',
      visibility: 'public',
      isDeleted: false,
    },
  },
  {
    id: 'active-two',
    data: {
      title: 'Active Two',
      summary: '',
      content: CONTENT_SENTINEL,
      category: 'Development',
      tagNames: ['React'],
      updatedAt: 1_740_000_000_000,
      status: 'active',
      visibility: 'public',
      isDeleted: false,
    },
  },
  {
    id: 'legacy-missing-fields',
    data: {
      title: 'Legacy Missing Fields',
      content: CONTENT_SENTINEL,
    },
  },
  {
    id: 'private-prompt',
    data: {
      title: 'Private Prompt',
      content: CONTENT_SENTINEL,
      status: 'published',
      visibility: 'private',
      isDeleted: false,
    },
  },
  {
    id: 'deleted-prompt',
    data: {
      title: 'Deleted Prompt',
      content: CONTENT_SENTINEL,
      status: 'active',
      visibility: 'public',
      isDeleted: true,
    },
  },
  {
    id: 'draft-prompt',
    data: {
      title: 'Draft Prompt',
      content: CONTENT_SENTINEL,
      status: 'draft',
      visibility: 'public',
      isDeleted: false,
    },
  },
];

function assertExplicitPublicContract() {
  assert.equal(isStrictSeoBuild({ VERCEL_ENV: 'production' }), true);
  assert.equal(isStrictSeoBuild({ BUILD_SEO_STRICT: '1' }), true);
  assert.equal(isStrictSeoBuild({}), false);
  assert.equal(isPublicPromptRecord(validDocuments[0].data), true);
  assert.equal(isPublicPromptRecord(validDocuments[1].data), true);
  assert.equal(isPublicPromptRecord(validDocuments[2].data), false);
  assert.equal(isPublicPromptRecord(validDocuments[3].data), false);
  assert.equal(isPublicPromptRecord(validDocuments[4].data), false);
  assert.equal(isPublicPromptRecord(validDocuments[5].data), false);
  assert.equal(
    isPublicPromptRecord({
      status: 'published',
      visibility: 'team',
      isDeleted: false,
    }),
    false
  );
  assert.equal(sanitizePublicPrompt('bad/id', validDocuments[0].data), null);
}

function assertSnapshotSanitization() {
  const snapshot = buildSeoSnapshot(validDocuments, {
    generatedAt: '2026-01-01T00:00:00.000Z',
    strict: true,
  });
  assert.equal(snapshot.prompts.length, 2);
  assert.deepEqual(
    snapshot.prompts.map((prompt) => prompt.id),
    ['published-one', 'active-two']
  );
  assert.equal(JSON.stringify(snapshot).includes(CONTENT_SENTINEL), false);
  assert.equal('content' in snapshot.prompts[0], false);
}

async function assertStrictSnapshotFailures() {
  await assert.rejects(
    createSeoSnapshot({
      credentialsAvailable: false,
      strict: true,
    }),
    /Strict SEO build requires/
  );
  await assert.rejects(
    createSeoSnapshot({
      credentialsAvailable: true,
      strict: true,
      loadPublicPrompts: async () => {
        throw new Error('mock Firestore query failure');
      },
    }),
    /Strict SEO build failed/
  );

  const offline = await createSeoSnapshot({
    credentialsAvailable: false,
    strict: false,
    now: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(offline.prompts.length, 0);
  assert.equal(offline.source, 'offline');
}

function assertProductionCliUsesFirestoreLoader(tempRoot) {
  const result = spawnSync(
    process.execPath,
    ['scripts/build-seo-snapshot.mjs'],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...process.env,
        VERCEL_ENV: 'production',
        FIREBASE_SERVICE_ACCOUNT: '{invalid-json',
        SEO_SNAPSHOT_PATH: join(tempRoot, 'strict-cli-snapshot.json'),
      },
    }
  );

  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Strict SEO build failed while querying public prompts/
  );
  assert.doesNotMatch(
    result.stderr,
    /loadPublicPrompts must be a function/
  );
}

function assertMigrationPlanner() {
  const updateTime = { seconds: 1_750_000_000, nanoseconds: 0 };
  assert.deepEqual(
    planPublicPromptBackfill('legacy', {
      title: 'Legacy',
    }, updateTime),
    {
      id: 'legacy',
      updates: {
        visibility: 'public',
        status: 'active',
        isDeleted: false,
      },
      updateTime,
    }
  );
  assert.deepEqual(
    planPublicPromptBackfill('partial', {
      title: 'Partial',
      visibility: 'public',
    }, updateTime),
    {
      id: 'partial',
      updates: {
        status: 'active',
        isDeleted: false,
      },
      updateTime,
    }
  );
  assert.equal(
    planPublicPromptBackfill('draft', {
      status: 'draft',
    }),
    null
  );
  assert.equal(
    planPublicPromptBackfill('private', {
      status: 'published',
      visibility: 'private',
      isDeleted: false,
    }),
    null
  );
  assert.equal(
    planPublicPromptBackfill('already-migrated', {
      status: 'published',
      visibility: 'public',
      isDeleted: false,
    }),
    null
  );
  assert.throws(
    () => parseMigrationMode(['--apply']),
    /confirm-reviewed-publication/
  );
  const dryRunMode = parseMigrationMode([]);
  assert.equal(dryRunMode.apply, false);
  assert.equal(dryRunMode.reviewed, false);
  assert.match(dryRunMode.planPath, /public-prompt-migration-plan\.json$/);

  const applyMode = parseMigrationMode([
    '--apply',
    '--confirm-reviewed-publication',
  ]);
  assert.equal(applyMode.apply, true);
  assert.equal(applyMode.reviewed, true);
  assert.match(applyMode.planPath, /public-prompt-migration-plan\.json$/);
}

function assertReviewedMigrationPlan(tempRoot) {
  const planPath = join(tempRoot, 'reviewed-plan.json');
  const reviewedPlan = [
    {
      id: 'legacy',
      updates: {
        visibility: 'public',
        status: 'active',
        isDeleted: false,
      },
      updateTime: {
        seconds: 1_750_000_000,
        nanoseconds: 0,
      },
    },
  ];
  writeMigrationPlan(reviewedPlan, planPath, {
    generatedAt: '2026-01-01T00:00:00.000Z',
    projectId: 'prompt-kit-7a67e',
  });
  const reviewedDocument = readMigrationPlan(planPath);
  assert.equal(reviewedDocument.generatedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(reviewedDocument.projectId, 'prompt-kit-7a67e');
  assert.deepEqual(reviewedDocument.plan, reviewedPlan);

  writeFileSync(
    planPath,
    JSON.stringify({
      schemaVersion: 1,
      generatedAt: '2026-01-01T00:00:00.000Z',
      projectId: 'prompt-kit-7a67e',
      plan: [
        {
          id: 'legacy',
          updates: { visibility: 'private' },
          updateTime: { seconds: 1, nanoseconds: 0 },
        },
      ],
    }),
    'utf8'
  );
  assert.throws(() => readMigrationPlan(planPath), /unsafe value/);
}

function assertSitemapAndPrerender(tempRoot) {
  const distDir = join(tempRoot, 'dist');
  const publicDir = join(tempRoot, 'public');
  const snapshotPath = join(tempRoot, 'seo-prompts.json');
  mkdirSync(distDir, { recursive: true });
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(join(distDir, 'index.html'), templateHtml, 'utf8');

  const emptySnapshot = createEmptySeoSnapshot({
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
  writeSeoSnapshot(emptySnapshot, snapshotPath);

  const zeroResult = prerenderFromSnapshot({ snapshotPath, distDir });
  assert.equal(zeroResult.detailPageCount, 0);
  assert.deepEqual(
    readdirSync(distDir).filter((name) => name === 'p'),
    []
  );
  const zeroPromptsHtml = readFileSync(
    join(distDir, 'prompts/index.html'),
    'utf8'
  );
  assert.match(zeroPromptsHtml, /目前沒有符合條件的公開指令/);
  const zeroSitemap = generateSitemap({
    snapshotPath,
    outputPath: join(publicDir, 'sitemap-empty.xml'),
    now: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(
    (zeroSitemap.xml.match(/<url>/g) || []).length,
    3
  );
  assert.doesNotMatch(zeroSitemap.xml, /\/p\//);

  const snapshot = buildSeoSnapshot(validDocuments, {
    generatedAt: '2026-01-01T00:00:00.000Z',
    strict: true,
  });
  writeSeoSnapshot(snapshot, snapshotPath);

  const sitemapResult = generateSitemap({
    snapshotPath,
    outputPath: join(publicDir, 'sitemap.xml'),
    now: '2026-01-01T00:00:00.000Z',
  });
  assert.match(sitemapResult.xml, /\/p\/published-one/);
  assert.match(sitemapResult.xml, /\/p\/active-two/);
  assert.doesNotMatch(sitemapResult.xml, /legacy-missing-fields/);
  assert.doesNotMatch(sitemapResult.xml, /private-prompt/);
  assert.doesNotMatch(sitemapResult.xml, /deleted-prompt/);

  const rendered = prerenderFromSnapshot({ snapshotPath, distDir });
  assert.equal(rendered.detailPageCount, 2);

  const promptsHtml = readFileSync(
    join(distDir, 'prompts/index.html'),
    'utf8'
  );
  assert.match(promptsHtml, /A public summary for a published prompt/);
  assert.doesNotMatch(promptsHtml, new RegExp(CONTENT_SENTINEL));

  const detailHtml = readFileSync(
    join(distDir, 'p/published-one/index.html'),
    'utf8'
  );
  assert.match(detailHtml, /A public summary for a published prompt/);
  assert.doesNotMatch(detailHtml, new RegExp(CONTENT_SENTINEL));
  assert.doesNotMatch(detailHtml, /articleBody/);
  assert.match(detailHtml, /<div id="public-preview">/);
  assert.match(detailHtml, /data-discovery-route="\/p\/published-one"/);
  assert.match(detailHtml, /Public prompt metadata is refreshed on each production build/);
  writeLlmFeeds(distDir, snapshot);
  const fullFeed = readFileSync(join(distDir, 'llms-full.txt'), 'utf8');
  assert.match(fullFeed, /\[Published One\]\(https:\/\/www\.205011\.xyz\/p\/published-one\)/);
  assert.doesNotMatch(fullFeed, /legacy-missing-fields|private-prompt|deleted-prompt/);

  const dashboardHtml = readFileSync(
    join(distDir, 'dashboard/index.html'),
    'utf8'
  );
  const settingsHtml = readFileSync(
    join(distDir, 'settings/index.html'),
    'utf8'
  );
  assert.match(dashboardHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.match(settingsHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.equal(
    readFileSync(join(distDir, 'index.html'), 'utf8'),
    templateHtml
  );

  const firebaseApiFallback = writeFirebaseStaticResponse({ distDir });
  const firebaseApiBody = JSON.parse(
    readFileSync(firebaseApiFallback, 'utf8')
  );
  assert.equal(firebaseApiBody.code, 'firebase_static_demo');
  assert.match(firebaseApiBody.error, /Vercel/);
}

async function assertLiveDiscovery() {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { createDiscoveryHandler } = await server.ssrLoadModule('/api/discovery.ts');
    const publicPrompt = sanitizePublicPrompt(validDocuments[0].id, validDocuments[0].data);
    assert(publicPrompt);
    const current = new Map([[publicPrompt.id, {
      ...publicPrompt,
      favorite: true,
      content: 'Test public body containing </script> and $&.',
    }]]);
    const route = createDiscoveryHandler({
      list: async () => [...current.values()],
      detail: async id => current.get(id) ?? null,
      template: async () => templateHtml,
    });
    const request = (view, id, method = 'GET') => {
      const url = new URL('https://www.205011.xyz/api/discovery');
      url.searchParams.set('view', view);
      if (id) url.searchParams.set('id', id);
      return route(new Request(url, { method }));
    };

    const page = await request('detail', publicPrompt.id);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    const body = await page.text();
    assert.match(body, /Test public body containing &lt;\/script&gt; and \$&amp;/);
    assert.match(body, /data-discovery-route="\/p\/published-one"/);
    assert.doesNotMatch(body, new RegExp(CONTENT_SENTINEL));
    assert.equal((await request('detail', publicPrompt.id, 'HEAD')).body, null);
    assert.match(await (await request('home')).text(), /Published One/);
    assert.match(await (await request('sitemap')).text(), /\/p\/published-one/);
    assert.match(await (await request('full')).text(), /\[Published One\]/);

    // A publication change is read by the next invocation, without a new build.
    current.delete(publicPrompt.id);
    const missing = await request('detail', publicPrompt.id);
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get('x-robots-tag'), /noindex/);
    assert.doesNotMatch(await missing.text(), /<link rel="canonical"/);
    assert.doesNotMatch(await (await request('sitemap')).text(), /published-one/);
    assert.doesNotMatch(await (await request('full')).text(), /Published One/);
    assert.equal((await request('detail', '..')).status, 404);
    assert.equal((await request('home', null, 'POST')).status, 405);

    const unavailable = createDiscoveryHandler({
      list: async () => { throw new Error('Unavailable'); },
      detail: async () => { throw new Error('Unavailable'); },
      template: async () => templateHtml,
    });
    const retry = await unavailable(new Request('https://www.205011.xyz/api/discovery?view=detail&id=published-one'));
    assert.equal(retry.status, 503);
    assert.equal(retry.headers.get('retry-after'), '60');
  } finally {
    await server.close();
  }
}

async function main() {
  assertExplicitPublicContract();
  assertSnapshotSanitization();
  await assertStrictSnapshotFailures();
  assertMigrationPlanner();
  await assertLiveDiscovery();

  const tempRoot = mkdtempSync(join(tmpdir(), 'prompt-kit-seo-'));
  try {
    assertProductionCliUsesFirestoreLoader(tempRoot);
    assertReviewedMigrationPlan(tempRoot);
    assertSitemapAndPrerender(tempRoot);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }

  console.log('[test:build] SEO snapshot, strict build, migration, sitemap, prerender, and live discovery checks passed.');
}

main().catch((error) => {
  console.error('[test:build] Failed:', error);
  process.exitCode = 1;
});
