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
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

function setRobotsMeta(html, noindex) {
  const content = noindex ? 'noindex, nofollow' : 'index, follow';
  const pattern =
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/;
  const tag = `<meta name="robots" content="${content}" />`;
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

function replaceJsonLd(html, jsonLd) {
  if (!jsonLd) return html;
  const serialized = JSON.stringify(jsonLd, null, 2).replace(/</g, '\\u003c');
  const tag = `<script type="application/ld+json">\n${serialized}\n    </script>`;
  const pattern = /<script type="application\/ld\+json">[\s\S]*?<\/script>/;
  return pattern.test(html)
    ? html.replace(pattern, tag)
    : html.replace('</head>', `    ${tag}\n  </head>`);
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
    noscriptHtml = null,
  }
) {
  const absoluteImage = new URL(ogImage, canonicalUrl).href;
  let html = templateHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = replaceNamedMeta(html, 'name', 'description', description);
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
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
  html = replaceJsonLd(html, jsonLd);

  if (noscriptHtml) {
    html = html.replace(
      /<noscript>[\s\S]*?<\/noscript>/,
      `<noscript>\n${noscriptHtml}\n    </noscript>`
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

function renderPromptsIndex(snapshot, siteUrl, templateHtml) {
  const listItems = snapshot.prompts
    .map(
      (prompt) => `
        <article>
          <h2><a href="${escapeHtml(`${siteUrl}/p/${encodeURIComponent(prompt.id)}`)}">${escapeHtml(prompt.title)}</a></h2>
          <p>${escapeHtml(buildPromptDescription(prompt))}</p>
          <p>${escapeHtml(prompt.category)}${prompt.tagNames.length ? ` · ${escapeHtml(prompt.tagNames.join(', '))}` : ''}</p>
        </article>`
    )
    .join('');

  const noscriptHtml = `
      <main>
        <h1>Prompt Library — Prompt Kit</h1>
        <p>Browse the current public prompt metadata index. Prompt content is available inside the application.</p>
        <section>
          <h2>Public prompts</h2>
          ${
            snapshot.prompts.length
              ? listItems
              : '<p>No public prompt metadata is currently listed. The next production build refreshes this index.</p>'
          }
        </section>
        <p>${escapeHtml(PUBLIC_METADATA_NOTE)}</p>
        <p><a href="/about">About Prompt Kit</a></p>
      </main>
  `.trim();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${siteUrl}/prompts#webpage`,
    url: `${siteUrl}/prompts`,
    name: 'Prompt Library — Prompt Kit',
    description:
      'A metadata index of publicly listed AI prompts maintained in Prompt Kit.',
    inLanguage: 'zh-Hant',
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: snapshot.prompts.length,
      itemListElement: snapshot.prompts.map((prompt, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: prompt.title,
        url: `${siteUrl}/p/${encodeURIComponent(prompt.id)}`,
      })),
    },
  };

  return replaceHtmlMetadata(templateHtml, {
    title: 'Prompt Library — Prompt Kit',
    description:
      'Browse public AI prompt metadata, categories, and topics curated in Prompt Kit.',
    canonicalUrl: `${siteUrl}/prompts`,
    jsonLd,
    noscriptHtml,
  });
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
    title: 'About Prompt Kit',
    description:
      'Learn how Prompt Kit organizes reusable AI prompts, public metadata, and local workflow tools.',
    canonicalUrl: `${siteUrl}/about`,
    jsonLd,
    noscriptHtml: `
      <main>
        <h1>About Prompt Kit</h1>
        <p>Prompt Kit organizes reusable AI instructions into a searchable knowledge base and workflow workspace.</p>
        <p>Public prompt pages expose metadata for discovery. Interactive prompt content remains inside the application.</p>
        <p><a href="/prompts">Browse public prompts</a></p>
      </main>
    `.trim(),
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

function renderPromptDetail(prompt, siteUrl, templateHtml) {
  const description = buildPromptDescription(prompt);
  const canonicalUrl = `${siteUrl}/p/${encodeURIComponent(prompt.id)}`;
  const dateModified = prompt.updatedAt
    ? new Date(prompt.updatedAt).toISOString()
    : undefined;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${canonicalUrl}#article`,
    url: canonicalUrl,
    headline: prompt.title,
    description,
    inLanguage: prompt.language || 'zh-Hant',
    articleSection: prompt.category,
    keywords: prompt.tagNames,
    dateModified,
    isPartOf: { '@id': `${siteUrl}/#website` },
    publisher: { '@id': `${siteUrl}/#organization` },
  };
  const noscriptHtml = `
      <main>
        <article>
          <h1>${escapeHtml(prompt.title)}</h1>
          <p><strong>Category:</strong> ${escapeHtml(prompt.category)}</p>
          ${prompt.tagNames.length ? `<p><strong>Topics:</strong> ${escapeHtml(prompt.tagNames.join(', '))}</p>` : ''}
          <p>${escapeHtml(description)}</p>
          <p>${escapeHtml(PUBLIC_METADATA_NOTE)}</p>
          <p><a href="/prompts">Browse the public prompt index</a></p>
        </article>
      </main>
  `.trim();

  return replaceHtmlMetadata(templateHtml, {
    title: `${prompt.title} — Prompt Kit`,
    description,
    canonicalUrl,
    ogType: 'article',
    jsonLd,
    noscriptHtml,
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
