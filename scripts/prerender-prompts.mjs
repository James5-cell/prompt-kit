/**
 * Prerender public static routes and public prompt metadata from the shared SEO
 * snapshot. Prompt content is deliberately absent from this build output.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import discovery from '../src/config/publicDiscovery.json' with { type: 'json' };
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  readSeoSnapshot,
  resolveSnapshotPath,
} from './build-seo-snapshot.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SITE_URL = 'https://www.205011.xyz';
export const DEFAULT_DIST_DIR = resolve(ROOT_DIR, 'dist');
export const GLOBAL_OG_IMAGE_PATH = '/og-image.png';

const PUBLIC_METADATA_NOTE =
  'Public prompt metadata is refreshed on each production build. The interactive app checks current Firestore visibility at runtime.';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceNamedMeta(html, attribute, name, content) {
  const pattern = new RegExp(
    `<meta\\s+${attribute}="${escapeRegExp(name)}"\\s+content="[^"]*"\\s*\\/?>`
  );
  const tag = `<meta ${attribute}="${name}" content="${escapeHtml(content)}" />`;
  if (pattern.test(html)) return html.replace(pattern, () => tag);
  return html.replace('</head>', () => `    ${tag}\n  </head>`);
}

function setRobotsMeta(html, noindex) {
  const content = noindex ? 'noindex, nofollow' : 'index, follow';
  const pattern =
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/;
  const tag = `<meta name="robots" content="${content}" />`;
  if (pattern.test(html)) return html.replace(pattern, () => tag);
  return html.replace('</head>', () => `    ${tag}\n  </head>`);
}

function replaceJsonLd(html, jsonLd) {
  if (!jsonLd) return html;
  const serialized = JSON.stringify(jsonLd, null, 2).replace(/</g, '\\u003c');
  const tag = `<script type="application/ld+json">\n${serialized}\n    </script>`;
  const pattern = /<script type="application\/ld\+json">[\s\S]*?<\/script>/;
  return pattern.test(html)
    ? html.replace(pattern, () => tag)
    : html.replace('</head>', () => `    ${tag}\n  </head>`);
}

export function replaceHtmlMetadata(
  templateHtml,
  {
    title,
    description,
    canonicalUrl,
    ogType = 'website',
    ogImage = GLOBAL_OG_IMAGE_PATH,
    noindex = false,
    jsonLd = null,
    dropSchema = noindex,
    noscriptHtml = null,
    previewHtml = null,
  }
) {
  const absoluteImage = new URL(ogImage, canonicalUrl).href;
  let html = templateHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  html = replaceNamedMeta(html, 'name', 'description', description);
  const serverRoute = previewHtml && !noindex
    ? ` data-discovery-route="${escapeHtml(new URL(canonicalUrl).pathname)}"` : '';
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
    () => `<link rel="canonical" href="${escapeHtml(canonicalUrl)}"${serverRoute} />`
  );
  html = replaceNamedMeta(html, 'property', 'og:type', ogType);
  html = replaceNamedMeta(html, 'property', 'og:title', title);
  html = replaceNamedMeta(html, 'property', 'og:description', description);
  html = replaceNamedMeta(html, 'property', 'og:url', canonicalUrl);
  html = replaceNamedMeta(html, 'property', 'og:image', absoluteImage);
  html = replaceNamedMeta(html, 'property', 'og:image:secure_url', absoluteImage);
  html = replaceNamedMeta(html, 'property', 'og:image:alt', title);
  html = replaceNamedMeta(html, 'name', 'twitter:title', title);
  html = replaceNamedMeta(html, 'name', 'twitter:description', description);
  html = replaceNamedMeta(html, 'name', 'twitter:image', absoluteImage);
  html = replaceNamedMeta(html, 'name', 'twitter:image:alt', title);
  html = setRobotsMeta(html, noindex);
  html = dropSchema
    ? html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    : replaceJsonLd(html, jsonLd);

  if (noscriptHtml) {
    html = html.replace(
      /<noscript>[\s\S]*?<\/noscript>/,
      () => `<noscript>\n${noscriptHtml}\n    </noscript>`
    );
  }

  if (previewHtml) {
    html = html.replace(/<noscript>[\s\S]*?<\/noscript>/, '');
    html = html.replace('<div id="root"></div>', () =>
      `<div id="public-preview">${previewHtml}</div><div id="root" hidden></div>`
    );
  }
  return html;
}

function truncate(value, maxLength) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length <= maxLength
    ? text
    : `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export function buildPromptDescription(prompt) {
  if (prompt.summary) return truncate(prompt.summary, 160);
  const tags = prompt.tagNames.length
    ? ` Topics include ${prompt.tagNames.slice(0, 4).join(', ')}.`
    : '';
  return truncate(
    `Read public metadata for ${prompt.title}, a ${prompt.category} AI prompt in Prompt Kit.${tags}`,
    160
  );
}

function writeRouteFiles(distDir, subpath, htmlContent) {
  const cleanSub = subpath.replace(/^\/+|\/+$/g, '');
  if (!cleanSub || cleanSub.split('/').includes('..')) {
    throw new Error(`Unsafe prerender route: ${subpath}`);
  }

  const routeDir = resolve(distDir, cleanSub);
  mkdirSync(routeDir, { recursive: true });
  writeFileSync(resolve(routeDir, 'index.html'), htmlContent, 'utf8');
  writeFileSync(resolve(distDir, `${cleanSub}.html`), htmlContent, 'utf8');
}

function catalogItems(prompts, siteUrl) {
  return prompts.map(prompt => `
    <article class="card-base p-4">
      <p class="text-xs text-muted">${escapeHtml(prompt.category)}</p>
      <h2 class="mt-2 text-lg"><a class="text-accent" href="${siteUrl}/p/${encodeURIComponent(prompt.id)}">${escapeHtml(prompt.title)}</a></h2>
      <p class="mt-2 text-sm text-muted">${escapeHtml(buildPromptDescription(prompt))}</p>
    </article>`).join('');
}

function publicPreview(title, description, content) {
  return `<main class="public-preview-content">
    <nav aria-label="Prompt Kit" class="flex flex-wrap gap-4 text-accent">
      <a href="/">Prompt Kit</a><a href="/prompts">指令庫</a><a href="/about">收錄標準</a>
    </nav>
    <h1 class="mt-6 text-2xl">${escapeHtml(title)}</h1>
    ${description ? `<p class="mt-2 text-muted">${escapeHtml(description)}</p>` : ''}
    ${content}
  </main>`;
}

function breadcrumb(siteUrl, items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], index) => ({
      '@type': 'ListItem', position: index + 1, name, item: siteUrl + path,
    })),
  };
}

export function renderPromptsIndex(snapshot, siteUrl, templateHtml, { query = '', category = '' } = {}) {
  const allPrompts = snapshot.prompts;
  const search = query.trim().toLowerCase();
  const prompts = allPrompts.filter(prompt => {
    const inCategory = !category || prompt.category.toLowerCase() === category.toLowerCase();
    return inCategory && (!search || [prompt.title, prompt.summary, ...prompt.tagNames]
      .join(' ').toLowerCase().includes(search));
  });
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [{
      '@type': 'CollectionPage',
      '@id': `${siteUrl}/prompts#webpage`,
      url: `${siteUrl}/prompts`,
      name: discovery.catalog.title,
      description: discovery.catalog.description,
      inLanguage: 'zh-Hant',
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: prompts.length,
        itemListElement: prompts.map((prompt, index) => ({
          '@type': 'ListItem', position: index + 1, name: prompt.title,
          url: `${siteUrl}/p/${encodeURIComponent(prompt.id)}`,
        })),
      },
    }, breadcrumb(siteUrl, [['首頁', '/'], ['指令庫', '/prompts']])],
  };
  return replaceHtmlMetadata(templateHtml, {
    ...discovery.catalog,
    canonicalUrl: `${siteUrl}/prompts`,
    jsonLd,
    previewHtml: publicPreview('公開 AI 指令庫', discovery.catalog.description, `
      <form class="mt-4 flex flex-wrap gap-2" action="/prompts">
        <label class="sr-only" for="discovery-query">搜尋指令</label>
        <input class="input-base" id="discovery-query" name="q" value="${escapeHtml(query)}" placeholder="搜尋名稱、摘要或標籤">
        ${category ? `<input type="hidden" name="category" value="${escapeHtml(category)}">` : ''}
        <button class="btn-secondary">搜尋</button>
      </form>
      <section class="design-card-grid mt-6" aria-label="公開指令">
        ${prompts.length ? catalogItems(prompts, siteUrl) : '<p>目前沒有符合條件的公開指令。</p>'}
      </section>`),
  });
}

export function renderHome(snapshot, siteUrl, templateHtml) {
  const featured = snapshot.prompts.filter(prompt => prompt.favorite)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.id.localeCompare(b.id)).slice(0, 3);
  return replaceHtmlMetadata(templateHtml, {
    ...discovery.home,
    canonicalUrl: siteUrl + '/',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', '@id': siteUrl + '/#website', name: 'Prompt Kit', url: siteUrl + '/',
          potentialAction: { '@type': 'SearchAction', target: siteUrl + '/prompts?q={search_term_string}',
            'query-input': 'required name=search_term_string' } },
        { '@type': 'Organization', '@id': siteUrl + '/#organization', name: 'Prompt Kit', url: siteUrl + '/',
          logo: siteUrl + '/logo.png', sameAs: ['https://github.com/James5-cell/prompt-kit'] },
        { '@type': 'SoftwareApplication', '@id': siteUrl + '/#software', name: 'Prompt Kit', url: siteUrl + '/',
          operatingSystem: 'Web', applicationCategory: 'UtilitiesApplication', description: discovery.home.description },
      ],
    },
    previewHtml: publicPreview('找到实用指令，立即体验效果', discovery.home.description, `
      ${featured.length ? `<section class="design-card-grid mt-6" aria-label="精選指令">${catalogItems(featured, siteUrl)}</section>` : ''}
      <a class="btn-secondary mt-6" href="/prompts">瀏覽全部指令</a>`),
  });
}

export function renderNotFound(templateHtml) {
  return replaceHtmlMetadata(templateHtml, {
    title: '頁面不存在 — Prompt Kit',
    description: '這個網址目前沒有可公開閱讀的內容。',
    canonicalUrl: DEFAULT_SITE_URL + '/',
    noindex: true,
    dropSchema: true,
    previewHtml: publicPreview('頁面不存在', '這個網址目前沒有可公開閱讀的內容。', ''),
  })
    .replace(/<link rel="canonical"[^>]*>/, '')
    .replace(/<script type="module"[^>]*>[\s\S]*?<\/script>/g, '');
}

export function promptLanguage(language) {
  if (!language) return 'zh-Hant';
  return {
    english: 'en', 中文: 'zh-Hant', chinese: 'zh-Hant', 繁體中文: 'zh-Hant', 简体中文: 'zh-Hans',
  }[language.toLowerCase()] || (/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(language) ? language : 'zh-Hant');
}

function renderAbout(siteUrl, templateHtml) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': `${siteUrl}/about#aboutpage`,
        url: `${siteUrl}/about`,
        name: 'About Prompt Kit',
        description:
          'Prompt Kit is a prompt knowledge base and workflow tool for organizing reusable AI instructions.',
        isPartOf: { '@id': `${siteUrl}/#website` },
      },
      {
        '@type': 'Organization',
        '@id': `${siteUrl}/#organization`,
        name: 'Prompt Kit',
        url: siteUrl,
        logo: `${siteUrl}/logo.png`,
      },
    ],
  };

  return replaceHtmlMetadata(templateHtml, {
    ...discovery.about,
    canonicalUrl: `${siteUrl}/about`,
    jsonLd,
    previewHtml: publicPreview('關於 Prompt Kit', discovery.about.description, `
      <section class="mt-6">
        <h2 class="text-xl">收錄標準</h2>
        <p class="mt-2">公開指令會說明用途、所需資料和使用環境。可先閱讀正文，再複製到適合的工具或使用站內試用。</p>
        <p class="mt-2">引用請標明指令標題、Prompt Kit、公開詳情網址與頁面標示的更新日期。</p>
        <p class="mt-4"><a href="/llms.txt">機器可讀指令索引</a></p>
      </section>`),
  });
}

function renderInternalRoute(templateHtml, siteUrl, route) {
  return replaceHtmlMetadata(templateHtml, {
    title: route.title,
    description: route.description,
    canonicalUrl: route.canonicalPath
      ? `${siteUrl}${route.canonicalPath}`
      : siteUrl,
    noindex: true,
    noscriptHtml: `<main><h1>${escapeHtml(route.title)}</h1><p>${escapeHtml(route.description)}</p></main>`,
  });
}

export function renderPromptDetail(prompt, siteUrl, templateHtml, { includeBody = false } = {}) {
  const description = buildPromptDescription(prompt);
  const canonicalUrl = `${siteUrl}/p/${encodeURIComponent(prompt.id)}`;
  const dateModified = prompt.updatedAt ? new Date(prompt.updatedAt).toISOString() : undefined;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${canonicalUrl}#article`,
    url: canonicalUrl,
    headline: prompt.title,
    description,
    inLanguage: promptLanguage(prompt.language),
    articleSection: prompt.category,
    keywords: prompt.tagNames,
    dateModified,
    isPartOf: { '@id': `${siteUrl}/#website` },
    publisher: { '@type': 'Organization', '@id': `${siteUrl}/#organization`, name: 'Prompt Kit' },
  };
  const preview = publicPreview(prompt.title, prompt.summary || description, `
    <article class="mt-4">
      <p class="text-muted">${escapeHtml(prompt.category)}${prompt.tagNames.length ? ` · ${escapeHtml(prompt.tagNames.join('、'))}` : ''}</p>
      ${[['使用說明', prompt.usageNotes], ['準備資料', prompt.inputHint], ['預期結果', prompt.outputHint],
        ['指令正文', includeBody ? prompt.content : '']].filter(([, value]) => value?.trim())
        .map(([label, value]) => `<section class="mt-6"><h2 class="text-xl">${label}</h2><p class="public-preview-text mt-2">${escapeHtml(value)}</p></section>`).join('')}
      ${dateModified ? `<p class="mt-4 text-muted">更新於 <time datetime="${dateModified}">${dateModified.slice(0, 10)}</time></p>` : ''}
      ${includeBody ? '' : `<p class="mt-4 text-muted">${PUBLIC_METADATA_NOTE}</p>`}
    </article>`);
  return replaceHtmlMetadata(templateHtml, {
    title: `${prompt.title} — Prompt Kit`,
    description,
    canonicalUrl,
    ogType: 'article',
    jsonLd: { '@context': 'https://schema.org', '@graph': [
      jsonLd,
      breadcrumb(siteUrl, [['首頁', '/'], ['指令庫', '/prompts'], [prompt.title, `/p/${encodeURIComponent(prompt.id)}`]]),
    ] },
    previewHtml: preview,
  });
}

const INTERNAL_ROUTES = [
  {
    path: 'dashboard',
    title: 'Dashboard — Prompt Kit',
    description: 'Prompt Kit dashboard alias.',
    canonicalPath: '/',
  },
  {
    path: 'settings',
    title: 'Settings — Prompt Kit',
    description: 'Local model and API key settings for Prompt Kit.',
    canonicalPath: '/settings',
  },
  {
    path: 'admin',
    title: 'Admin — Prompt Kit',
    description: 'Prompt Kit administration area.',
    canonicalPath: '/admin',
  },
  {
    path: 'skill-lab',
    title: 'Skill Lab — Prompt Kit',
    description: 'Prompt engineering workspace.',
    canonicalPath: '/skill-lab',
  },
  {
    path: 'dev-library',
    title: 'Dev Library — Prompt Kit',
    description: 'Developer resources and notes.',
    canonicalPath: '/dev-library',
  },
  {
    path: 'ai-insights',
    title: 'AI Insights — Prompt Kit',
    description: 'Internal AI research notes.',
    canonicalPath: '/ai-insights',
  },
];

export function prerenderFromSnapshot({
  snapshotPath = resolveSnapshotPath(),
  distDir = process.env.SEO_DIST_DIR || DEFAULT_DIST_DIR,
  siteUrl = process.env.SEO_SITE_URL || DEFAULT_SITE_URL,
} = {}) {
  const templatePath = resolve(distDir, 'index.html');
  if (!existsSync(templatePath)) {
    throw new Error(
      `Prerender template not found at ${templatePath}. Run "npm run build" after Vite produces dist/index.html.`
    );
  }

  const snapshot = readSeoSnapshot(snapshotPath);
  const templateHtml = readFileSync(templatePath, 'utf8');
  const cleanSiteUrl = siteUrl.replace(/\/+$/, '');

  rmSync(resolve(distDir, 'p'), { recursive: true, force: true });

  writeFileSync(resolve(distDir, '404.html'), renderNotFound(templateHtml), 'utf8');

  writeRouteFiles(
    distDir,
    'prompts',
    renderPromptsIndex(snapshot, cleanSiteUrl, templateHtml)
  );
  writeRouteFiles(
    distDir,
    'about',
    renderAbout(cleanSiteUrl, templateHtml)
  );

  for (const route of INTERNAL_ROUTES) {
    writeRouteFiles(
      distDir,
      route.path,
      renderInternalRoute(templateHtml, cleanSiteUrl, route)
    );
  }

  for (const prompt of snapshot.prompts) {
    writeRouteFiles(
      distDir,
      `p/${prompt.id}`,
      renderPromptDetail(prompt, cleanSiteUrl, templateHtml)
    );
  }

  return {
    snapshot,
    detailPageCount: snapshot.prompts.length,
    distDir,
  };
}

async function main() {
  const result = prerenderFromSnapshot();
  console.log(
    `[prerender] Wrote static routes and ${result.detailPageCount} public prompt detail page(s) to ${result.distDir}.`
  );
  console.log(
    '[prerender] Prompt content was omitted; public metadata refreshes on the next production build.'
  );
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  main().catch((error) => {
    console.error(`[prerender] Generation failed: ${error.message}`);
    process.exitCode = 1;
  });
}
