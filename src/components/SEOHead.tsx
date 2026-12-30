import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

interface SEOHeadProps {
  title: string;
  description?: string;
  keywords?: string;
  canonical?: string;
  ogType?: 'website' | 'article';
  ogImage?: string;
  noindex?: boolean;
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
}

const DEFAULT_DOMAIN = 'https://www.205011.xyz';
const DEFAULT_DESCRIPTION =
  'Prompt Kit 是一個專業的 AI Prompt 知識庫與工作流工具，整理、重用與優化 AI 提示詞，支援多模型即時執行與測試。';
const DEFAULT_KEYWORDS =
  'Prompt Kit, AI Prompts, 提示詞庫, Prompt Engineering, ChatGPT, Claude, Gemini, AI工作流, PostSoma';
const DEFAULT_OG_IMAGE = `${DEFAULT_DOMAIN}/og-image.png`;

function toAbsoluteUrl(url?: string): string {
  if (!url) return DEFAULT_OG_IMAGE;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const cleanPath = url.startsWith('/') ? url : `/${url}`;
  return `${DEFAULT_DOMAIN}${cleanPath}`;
}

export default function SEOHead({
  title,
  description = DEFAULT_DESCRIPTION,
  keywords = DEFAULT_KEYWORDS,
  canonical,
  ogType = 'website',
  ogImage = DEFAULT_OG_IMAGE,
  noindex = false,
  jsonLd,
}: SEOHeadProps) {
  const location = useLocation();
  const fullTitle = title.includes('Prompt Kit') ? title : `${title} — Prompt Kit`;
  const canonicalUrl = toAbsoluteUrl(canonical || location.pathname);
  const fullOgImage = toAbsoluteUrl(ogImage);

  useLayoutEffect(() => {
    const initialCanonical = document.head.querySelector('link[data-discovery-route]');
    if (!noindex && initialCanonical?.getAttribute('data-discovery-route') === location.pathname) return;
    initialCanonical?.removeAttribute('data-discovery-route');
    document.title = fullTitle;

    function updateTag(tag: string, key: string, name: string, attribute: string, value: string) {
      const selector = `${tag}[${key}="${name}"]`;
      const [existing, ...duplicates] = document.head.querySelectorAll(selector);
      duplicates.forEach(element => element.remove());
      const element = existing ?? document.head.appendChild(document.createElement(tag));
      element.setAttribute(key, name);
      element.setAttribute(attribute, value);
    }

    for (const [name, value] of Object.entries({
      description, keywords, robots: noindex ? 'noindex, nofollow' : 'index, follow',
      'twitter:card': 'summary_large_image',
      'twitter:title': fullTitle, 'twitter:description': description,
      'twitter:image': fullOgImage, 'twitter:image:alt': fullTitle,
    })) {
      updateTag('meta', 'name', name, 'content', value);
    }

    updateTag('link', 'rel', 'canonical', 'href', canonicalUrl);

    for (const [name, value] of Object.entries({
      'og:type': ogType, 'og:site_name': 'Prompt Kit', 'og:locale': 'zh_TW',
      'og:title': fullTitle, 'og:description': description, 'og:url': canonicalUrl,
      'og:image': fullOgImage, 'og:image:secure_url': fullOgImage,
      'og:image:type': 'image/png', 'og:image:width': '1200', 'og:image:height': '630',
      'og:image:alt': fullTitle,
    })) {
      updateTag('meta', 'property', name, 'content', value);
    }

    const [existing, ...duplicates] = document.head.querySelectorAll('script[type="application/ld+json"]');
    duplicates.forEach(element => element.remove());
    if (jsonLd) {
      const schema = existing ?? document.head.appendChild(document.createElement('script'));
      schema.setAttribute('type', 'application/ld+json');
      schema.textContent = JSON.stringify(jsonLd);
    } else {
      existing?.remove();
    }
  }, [canonicalUrl, description, fullOgImage, fullTitle, jsonLd, keywords, location.pathname, noindex, ogType]);

  return null;
}
