import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readSeoSnapshot } from './build-seo-snapshot.mjs';
import { buildPromptDescription, DEFAULT_SITE_URL } from './prerender-prompts.mjs';

function line(value) {
  return value.replace(/\s+/g, ' ').trim()
    .replace(/[\\`*_\[\]<>]/g, character => '\\' + character);
}

export function buildLlmFeed(prompts, { siteUrl = DEFAULT_SITE_URL, full = false } = {}) {
  const base = [
    '# Prompt Kit',
    '',
    '> Prompt Kit 是公開的 AI 指令知識庫，收錄翻譯、寫作、學習與研發工作流程。每條公開指令有固定的詳情網址，可查閱原文與使用條件。',
    '',
    '## 導覽與引用',
    '',
    `- [公開 AI 指令庫](${siteUrl}/prompts): 按分類、標籤與用途查找指令。`,
    `- [收錄標準與使用指南](${siteUrl}/about): 了解如何挑選、使用及引用指令。`,
    `- [網站地圖](${siteUrl}/sitemap.xml): 公開頁面的標準網址。`,
    ...(!full ? [`- [完整公開指令索引](${siteUrl}/llms-full.txt): 各指令的摘要與公開詳情連結。`] : []),
    '',
    '引用時請使用詳情網址、指令標題與頁面標示的更新日期。執行效果取決於使用的模型與輸入。',
  ];
  const entries = (full ? prompts : prompts.slice(0, 12)).map(prompt => {
    const link = `- [${line(prompt.title)}](${siteUrl}/p/${encodeURIComponent(prompt.id)}): ${line(buildPromptDescription(prompt))}`;
    return full ? `${link}\n  - 分類：${line(prompt.category)}${prompt.tagNames.length ? `。標籤：${prompt.tagNames.map(line).join('、')}` : ''}` : link;
  });
  return [...base, ...(entries.length ? ['', '## 公開指令', '', ...entries] : []), ''].join('\n');
}

export function writeLlmFeeds(distDir, snapshot, siteUrl) {
  writeFileSync(resolve(distDir, 'llms.txt'), buildLlmFeed(snapshot.prompts, { siteUrl }));
  writeFileSync(resolve(distDir, 'llms-full.txt'), buildLlmFeed(snapshot.prompts, { siteUrl, full: true }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  writeLlmFeeds(process.env.SEO_DIST_DIR || 'dist', readSeoSnapshot());
}
