import { useEffect } from 'react';

export const DATA_UPDATED_EVENT = 'srissgas:data-updated';

/**
 * Triggers a cross-module soft refresh without hard browser reloads.
 */
export function notifyDataUpdated(source?: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DATA_UPDATED_EVENT, { detail: { source } }));
  }
}

/**
 * Subscribes a page or component refresh callback to global data updates.
 */
export function useDataSync(onSync: () => void): void {
  useEffect(() => {
    const handler = () => {
      onSync();
    };
    window.addEventListener(DATA_UPDATED_EVENT, handler);
    return () => window.removeEventListener(DATA_UPDATED_EVENT, handler);
  }, [onSync]);
}
