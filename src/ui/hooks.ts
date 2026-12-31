import { useCallback, useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** The part of the URL after #. GitHub Pages cannot route, so links use the hash. */
export function useRoute(): string {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('hashchange', onChange);
      return () => window.removeEventListener('hashchange', onChange);
    },
    () => window.location.hash.replace(/^#\/?/, ''),
  );
}

let webGl: boolean | null = null;

export function hasWebGl(): boolean {
  if (webGl !== null) return webGl;
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    webGl = context !== null;
    // Browsers allow only a few contexts, so give this one back.
    context?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webGl = false;
  }
  return webGl;
}
