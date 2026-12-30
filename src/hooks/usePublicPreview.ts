import { useLayoutEffect } from 'react';

// Keep the server HTML visible while React reads the public catalog.
export function usePublicPreview(ready: boolean) {
  useLayoutEffect(() => {
    if (!ready) return;
    const preview = document.getElementById('public-preview');
    const root = document.getElementById('root');
    if (!preview || !root) return;
    preview.remove();
    root.hidden = false;
  }, [ready]);
}
