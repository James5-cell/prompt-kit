import { useLayoutEffect } from 'react';

/** Covers loading states on routes that mount their page metadata later. */
export function useNoIndex() {
  useLayoutEffect(() => {
    let meta = document.head.querySelector('meta[name="robots"]');
    if (!meta) {
      meta = document.head.appendChild(document.createElement('meta'));
      meta.setAttribute('name', 'robots');
    }
    meta.setAttribute('content', 'noindex, nofollow');
  }, []);
}
