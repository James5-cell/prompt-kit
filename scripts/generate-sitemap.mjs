/**
 * Generate sitemap.xml from the shared SEO snapshot.
 * The normal build writes directly to dist; the standalone command updates public.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  readSeoSnapshot,
  resolveSnapshotPath,
} from './build-seo-snapshot.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SITE_URL = 'https://www.205011.xyz';
export const DEFAULT_SITEMAP_PATH = resolve(ROOT_DIR, 'public/sitemap.xml');

const STATIC_ROUTES = [
  { path: '/', priority: '1.0', changefreq: 'weekly' },
  { path: '/prompts', priority: '0.9', changefreq: 'daily' },
  { path: '/about', priority: '0.8', changefreq: 'monthly' },
];

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? new Date().toISOString().slice(0, 10)
    : date.toISOString().slice(0, 10);
}

function renderUrlEntry({
  url,
  lastmod,
  changefreq,
  priority,
}) {
  return [
    '  <url>',
    `    <loc>${escapeXml(url)}</loc>`,
    `    <lastmod>${lastmod}</lastmod>`,
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
    '  </url>',
  ].join('\n');
}

export function buildSitemapXml(
  snapshot,
  {
    siteUrl = DEFAULT_SITE_URL,
    now = new Date().toISOString(),
  } = {}
) {
  const cleanSiteUrl = siteUrl.replace(/\/+$/, '');
  const buildDate = toDate(now);

  const staticEntries = STATIC_ROUTES.map((route) =>
    renderUrlEntry({
      url: `${cleanSiteUrl}${route.path}`,
      lastmod: buildDate,
      changefreq: route.changefreq,
      priority: route.priority,
    })
  );

  const promptEntries = snapshot.prompts.map((prompt) =>
    renderUrlEntry({
      url: `${cleanSiteUrl}/p/${encodeURIComponent(prompt.id)}`,
      lastmod: toDate(prompt.updatedAt || now),
      changefreq: 'weekly',
      priority: '0.8',
    })
  );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...staticEntries,
    ...promptEntries,
    '</urlset>',
    '',
  ].join('\n');
}

export function generateSitemap({
  snapshotPath = resolveSnapshotPath(),
  outputPath = resolve(
    process.env.SEO_PUBLIC_DIR || resolve(ROOT_DIR, 'public'),
    'sitemap.xml'
  ),
  siteUrl = process.env.SEO_SITE_URL || DEFAULT_SITE_URL,
  now = new Date().toISOString(),
} = {}) {
  const snapshot = readSeoSnapshot(snapshotPath);
  const xml = buildSitemapXml(snapshot, { siteUrl, now });
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, xml, 'utf8');
  return { outputPath, snapshot, xml };
}

async function main() {
  const dist = process.argv.includes('--dist');
  const { outputPath, snapshot } = generateSitemap(dist
    ? { outputPath: resolve(process.env.SEO_DIST_DIR || resolve(ROOT_DIR, 'dist'), 'sitemap.xml') }
    : {});
  console.log(
    `[sitemap] Wrote ${STATIC_ROUTES.length + snapshot.prompts.length} URL(s) to ${outputPath}.`
  );
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  main().catch((error) => {
    console.error(`[sitemap] Generation failed: ${error.message}`);
    process.exitCode = 1;
  });
}
