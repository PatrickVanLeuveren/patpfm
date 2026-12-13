import { useCallback, useEffect, useState } from 'react';
import { api, Unauthorized } from './api';

/** Loads data for a page and reloads on demand; a 401 sends the user back to the sign-in screen. */
export function useData<T>(path: string) {
  const [state, set] = useState<{ data?: T; error?: string }>({});
  const load = useCallback(() => {
    api<T>(path)
      .then((data) => set({ data }))
      .catch((e) =>
        e instanceof Unauthorized ? window.dispatchEvent(new Event('signed-out')) : set({ error: e.message }),
      );
  }, [path]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

/** Runs a change, shows what went wrong, reloads the list. */
export function useAction(reload: () => void) {
  const [error, setError] = useState('');
  const run = (p: Promise<unknown>) =>
    p
      .then(() => {
        setError('');
        reload();
        return true;
      })
      .catch((e) => {
        setError(e.message);
        return false;
      });
  return { error, run };
}
