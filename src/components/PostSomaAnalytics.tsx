import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    umami?: { track: (format: (payload: Record<string, unknown>) => Record<string, unknown>) => void };
  }
}

const CROSS_DOMAIN_LIST = [
  'postsoma-2050.website',
  'postsoma-2050.com',
  'www.205011.xyz',
  '205011.xyz',
  'www.205022.xyz',
  '205022.xyz',
  'www.205044.xyz',
  '205044.xyz',
  'www.205055.xyz',
  '205055.xyz',
  'www.205077.xyz',
  '205077.xyz',
  'quantbrews.win',
  'recipelab.cc',
  'www.readselah.org',
  'readselah.org',
  'prayselah.org',
  'postsomabooks.qzz.io',
];

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local')
  );
}

function isValidGaId(id?: string): id is string {
  return Boolean(
    id &&
      id !== 'PENDING' &&
      !id.startsWith('G-XXXXXXXX') &&
      id.startsWith('G-'),
  );
}

const TRACKED_PAGES = new Set(['/', '/about', '/prompts', '/dashboard', '/skill-lab', '/dev-library', '/ai-insights']);

function trackedPage(pathname: string): string | null {
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  const normalized = trimmed.toLowerCase();
  if (TRACKED_PAGES.has(normalized)) return normalized;
  if (/^\/p\/[A-Za-z0-9_.-]{1,128}$/.test(trimmed)) return trimmed;
  return null;
}

export default function PostSomaAnalytics() {
  const location = useLocation();
  const initializedRef = useRef(false);
  const lastTrackedPathRef = useRef<string | null>(null);
  const lastUmamiPathRef = useRef<string | null>(null);
  const [umamiReady, setUmamiReady] = useState(false);
  const [canLoadTrackers, setCanLoadTrackers] = useState(false);

  const env = import.meta.env;
  const isProduction = env.PROD;

  const rollupGaId =
    env.VITE_GA_ROLLUP_ID || env.NEXT_PUBLIC_GA_ROLLUP_ID || 'G-NZ2V582QTN';
  const projectGaId =
    env.VITE_GA_PROJECT_ID ||
    env.NEXT_PUBLIC_GA_PROJECT_ID ||
    env.NEXT_PUBLIC_GA_ID ||
    '';
  const projectName =
    env.VITE_GA_PROJECT_NAME || env.NEXT_PUBLIC_GA_PROJECT_NAME || 'prompt_kit';
  const cognitiveLayer =
    env.VITE_GA_COGNITIVE_LAYER ||
    env.NEXT_PUBLIC_GA_COGNITIVE_LAYER ||
    'Utility';
  const umamiWebsiteId =
    env.VITE_UMAMI_WEBSITE_ID || env.NEXT_PUBLIC_UMAMI_WEBSITE_ID || '';
  const umamiScriptUrl =
    env.VITE_UMAMI_SCRIPT_URL ||
    env.NEXT_PUBLIC_UMAMI_SCRIPT_URL ||
    'https://pulse.postsoma-2050.website/pulse.js';

  useEffect(() => {
    if (!isProduction || isLocalHostname(window.location.hostname)) return;
    const schedule = () => {
      if ('requestIdleCallback' in window) {
        const idle = window.requestIdleCallback(() => setCanLoadTrackers(true), { timeout: 2_000 });
        return () => window.cancelIdleCallback(idle);
      }
      const timeout = setTimeout(() => setCanLoadTrackers(true), 500);
      return () => clearTimeout(timeout);
    };
    if (document.readyState === 'complete') return schedule();
    let cancel: (() => void) | undefined;
    const loaded = () => { cancel = schedule(); };
    window.addEventListener('load', loaded, { once: true });
    return () => {
      window.removeEventListener('load', loaded);
      cancel?.();
    };
  }, [isProduction]);

  useEffect(() => {
    if (!canLoadTrackers || !isProduction || typeof window === 'undefined') return;
    if (isLocalHostname(window.location.hostname)) return;

    const hasRollup = isValidGaId(rollupGaId);
    const hasProject = isValidGaId(projectGaId) && projectGaId !== rollupGaId;
    const primaryGaId = hasRollup ? rollupGaId : hasProject ? projectGaId : '';

    if (primaryGaId && !document.getElementById('postsoma-ga4-gtag')) {
      const gtagScript = document.createElement('script');
      gtagScript.id = 'postsoma-ga4-gtag';
      gtagScript.async = true;
      gtagScript.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(primaryGaId)}`;
      document.head.appendChild(gtagScript);

      window.dataLayer = window.dataLayer || [];
      const gtag = function gtag() {
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer?.push(arguments);
      };
      window.gtag = window.gtag || gtag;

      window.gtag('set', 'linker', { domains: CROSS_DOMAIN_LIST });
      window.gtag('js', new Date());
      window.gtag('set', {
        project_name: projectName,
        cognitive_layer: cognitiveLayer,
      });

      if (hasRollup) {
        window.gtag('config', rollupGaId, {
          project_name: projectName,
          cognitive_layer: cognitiveLayer,
          send_page_view: false,
        });
      }

      if (hasProject) {
        window.gtag('config', projectGaId, {
          project_name: projectName,
          cognitive_layer: cognitiveLayer,
          send_page_view: false,
        });
      }

      // Wait for GA4 to read the incoming linker before cleaning the address bar.
      const incomingLinker = new URLSearchParams(window.location.search).get('_gl');
      if (incomingLinker !== null) {
        const replaceState = window.history.replaceState.bind(window.history);
        window.gtag('get', primaryGaId, 'client_id', (clientId: unknown) => {
          const url = new URL(window.location.href);
          if (!clientId || url.searchParams.get('_gl') !== incomingLinker) return;
          url.searchParams.delete('_gl');
          replaceState(window.history.state, '', url);
        });
      }

      initializedRef.current = true;
    }

  }, [
    canLoadTrackers,
    isProduction,
    rollupGaId,
    projectGaId,
    projectName,
    cognitiveLayer,
  ]);

  useEffect(() => {
    if (!canLoadTrackers || !isProduction || isLocalHostname(window.location.hostname) || !umamiWebsiteId || !umamiScriptUrl) return;
    if (window.umami) { setUmamiReady(true); return; }

    let script = document.getElementById('postsoma-umami-script');
    if (!script) {
      const tracker = document.createElement('script');
      tracker.id = 'postsoma-umami-script';
      tracker.async = true;
      tracker.src = umamiScriptUrl;
      tracker.setAttribute('data-website-id', umamiWebsiteId);
      tracker.setAttribute('data-auto-track', 'false');
      script = tracker;
      document.head.appendChild(script);
    }
    const ready = () => setUmamiReady(Boolean(window.umami));
    script.addEventListener('load', ready);
    return () => script.removeEventListener('load', ready);
  }, [canLoadTrackers, isProduction, umamiWebsiteId, umamiScriptUrl]);

  useEffect(() => {
    if (!canLoadTrackers || !isProduction || typeof window === 'undefined') return;
    if (isLocalHostname(window.location.hostname)) return;
    const analyticsPath = trackedPage(location.pathname);
    if (!analyticsPath) {
      lastTrackedPathRef.current = null;
      lastUmamiPathRef.current = null;
      return;
    }

    if (umamiReady && window.umami && lastUmamiPathRef.current !== analyticsPath) {
      lastUmamiPathRef.current = analyticsPath;
      void window.umami.track(payload => ({ ...payload, url: analyticsPath, title: 'Prompt Kit', referrer: '' }));
    }

    if (initializedRef.current && window.gtag && lastTrackedPathRef.current !== analyticsPath) {
      lastTrackedPathRef.current = analyticsPath;
      window.gtag('event', 'page_view', {
        page_path: analyticsPath,
        page_location: `${window.location.origin}${analyticsPath}`,
        page_title: 'Prompt Kit',
        page_referrer: '',
        project_name: projectName,
        cognitive_layer: cognitiveLayer,
      });
    }
  }, [canLoadTrackers, isProduction, location.pathname, projectName, cognitiveLayer, umamiReady]);

  return null;
}
