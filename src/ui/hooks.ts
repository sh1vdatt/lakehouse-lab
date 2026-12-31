import { useSyncExternalStore } from 'react';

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
