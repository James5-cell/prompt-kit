import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { DEFAULT_SITE_URL } from './generate-sitemap.mjs';

const { values } = parseArgs({ options: {
  origin: { type: 'string', default: DEFAULT_SITE_URL },
  'expected-count': { type: 'string' },
} });
const origin = new URL(values.origin);
assert(/^https?:$/.test(origin.protocol) && origin.href === `${origin.origin}/`, 'Use an HTTP(S) origin without a path or credentials.');
const expectedCount = values['expected-count'];
assert(expectedCount === undefined || /^\d+$/.test(expectedCount) && Number.isSafeInteger(Number(expectedCount)), '--expected-count must be a nonnegative integer.');

const problems = [];
const core = ['/', '/prompts', '/about'];
const isIndexBlocked = value => /\b(noindex|none)\b/i.test(value);

async function get(path, expectedStatus = 200) {
  try {
    const response = await fetch(new URL(path, origin), {
      redirect: 'manual', signal: AbortSignal.timeout(15_000),
    });
    if (response.status !== expectedStatus) problems.push(`${path}: HTTP ${response.status}, expected ${expectedStatus}`);
    return { body: await response.text(), headers: response.headers };
  } catch (error) {
    problems.push(`${path}: ${error.message}`);
    return { body: '', headers: new Headers() };
  }
}

// Parse the fetched response, without running its scripts or loading its assets.
function inspectHtml(page, html) {
  return page.evaluate(markup => {
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    const visible = selector => [...doc.querySelectorAll(selector)]
      .filter(node => !node.closest('noscript, template, [hidden]'));
    return {
      titles: [...doc.querySelectorAll('head title')].map(node => node.textContent.trim()),
      canonical: [...doc.querySelectorAll('head link[rel~="canonical"]')].map(node => node.getAttribute('href')),
      descriptions: [...doc.querySelectorAll('head meta[name="description" i]')].map(node => node.content.trim()),
      robots: [...doc.querySelectorAll('head meta[name="robots" i], head meta[name="googlebot" i]')].map(node => node.content),
      headings: visible('main h1').map(node => node.textContent.trim()),
      links: visible('main a[href]').map(node => node.getAttribute('href')),
      hasPromptBody: visible('main article section').some(section =>
        section.querySelector('h2')?.textContent.trim() === '指令正文' && !!section.querySelector('p')?.textContent.trim()),
    };
  }, html);
}

function promptUrls(urls, source) {
  const valid = new Set();
  for (const href of urls) {
    const url = URL.canParse(href, DEFAULT_SITE_URL) ? new URL(href, DEFAULT_SITE_URL) : null;
    if (!url?.pathname.startsWith('/p/')) continue;
    const canonical = `${DEFAULT_SITE_URL}${url.pathname}`;
    if (url.href !== canonical || !/^\/p\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,128}$/.test(url.pathname)) {
      problems.push(`${source}: invalid public prompt URL ${url.href}`);
    } else {
      valid.add(canonical);
    }
  }
  return valid;
}

function compare(left, leftName, right, rightName) {
  const missing = [...left].filter(url => !right.has(url));
  if (missing.length) problems.push(`${rightName}: missing ${missing.length} URL(s) from ${leftName}: ${missing.join(', ')}`);
}

async function inspectPublicPage(page, path, requirePromptBody = false) {
  const { body, headers } = await get(path);
  const info = await inspectHtml(page, body);
  if (!headers.get('content-type')?.startsWith('text/html')) problems.push(`${path}: expected HTML`);
  if (info.canonical.length !== 1 || info.canonical[0] !== `${DEFAULT_SITE_URL}${path}`) {
    problems.push(`${path}: expected a single self-canonical, got ${info.canonical.join(', ') || 'none'}`);
  }
  if (info.titles.length !== 1 || !info.titles[0] || info.descriptions.length !== 1 || !info.descriptions[0]) {
    problems.push(`${path}: expected one nonempty title and meta description`);
  }
  if (info.headings.length !== 1 || !info.headings[0]) problems.push(`${path}: expected one visible page heading in the initial HTML`);
  if (isIndexBlocked([headers.get('x-robots-tag'), ...info.robots].join(' '))) problems.push(`${path}: indexing is blocked`);
  if (requirePromptBody && !info.hasPromptBody) problems.push(`${path}: prompt body is missing from the initial HTML`);
  return info;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route('**/*', route => route.abort());
  const [html, sitemap, shortFeed, fullFeed, robots] = await Promise.all([
    Promise.all(core.map(path => inspectPublicPage(page, path))),
    get('/sitemap.xml'), get('/llms.txt'), get('/llms-full.txt'), get('/robots.txt'),
  ]);
  const sitemapUrls = await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return doc.documentElement.localName === 'urlset' && !doc.querySelector('parsererror')
      ? [...doc.querySelectorAll('url > loc')].map(node => node.textContent.trim()) : null;
  }, sitemap.body);
  if (!sitemapUrls || !/^(application|text)\/xml\b/.test(sitemap.headers.get('content-type') ?? '')) problems.push('/sitemap.xml: expected an XML sitemap');
  const catalog = promptUrls(html[1].links, '/prompts');
  const mapped = promptUrls(sitemapUrls ?? [], '/sitemap.xml');
  const shortLinks = [...shortFeed.body.matchAll(/^\s*- \[.*?\]\(([^\s)]+)\)/gm)].map(match => match[1]);
  const fullLinks = [...fullFeed.body.matchAll(/^\s*- \[.*?\]\(([^\s)]+)\)/gm)].map(match => match[1]);
  const full = promptUrls(fullLinks, '/llms-full.txt');
  for (const [path, links, headers] of [['/llms.txt', shortLinks, shortFeed.headers], ['/llms-full.txt', fullLinks, fullFeed.headers]]) {
    if (!headers.get('content-type')?.startsWith('text/plain') || !links.includes(`${DEFAULT_SITE_URL}/prompts`)) {
      problems.push(`${path}: expected a text feed with a Markdown link to the public catalog`);
    }
  }
  if (!shortLinks.includes(`${DEFAULT_SITE_URL}/llms-full.txt`)) problems.push('/llms.txt: expected a link to the complete index');
  compare(promptUrls(shortLinks, '/llms.txt'), '/llms.txt', catalog, '/prompts');
  for (const path of core) {
    if (!sitemapUrls?.includes(`${DEFAULT_SITE_URL}${path}`)) problems.push(`/sitemap.xml: missing ${path}`);
  }
  if (!robots.body.split(/\r?\n/).some(line => line.trim() === `Sitemap: ${DEFAULT_SITE_URL}/sitemap.xml`)) {
    problems.push('/robots.txt: canonical sitemap declaration is missing');
  }
  compare(catalog, '/prompts', mapped, '/sitemap.xml');
  compare(mapped, '/sitemap.xml', catalog, '/prompts');
  compare(catalog, '/prompts', full, '/llms-full.txt');
  compare(full, '/llms-full.txt', catalog, '/prompts');
  if (expectedCount !== undefined && catalog.size !== Number(expectedCount)) {
    problems.push(`/prompts: expected ${expectedCount} public links, got ${catalog.size}`);
  }

  const detailUrls = [...new Set([...catalog, ...mapped, ...full])];
  for (let start = 0; start < detailUrls.length; start += 4) {
    await Promise.all(detailUrls.slice(start, start + 4).map(url => inspectPublicPage(page, new URL(url).pathname, true)));
  }
  const missing = `discovery-check-${randomUUID()}`;
  await Promise.all([get(`/${missing}`, 404), get(`/p/${missing}`, 404)]);

  console.log(`Public prompts: ${catalog.size} catalog, ${mapped.size} sitemap, ${full.size} full feed. Checked ${detailUrls.length} detail responses.`);
  if (problems.length) {
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else {
    console.log(`Public discovery passed on ${origin.origin}.`);
  }
} finally {
  await browser.close();
}
