import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, Unauthorized } from './api';
import { Home, Insights, Outlook, Recurring, Transactions } from './pages';
import './style.css';

const PAGES = [
  ['home', 'Home', Home],
  ['insights', 'Insights', Insights],
  ['outlook', 'Outlook', Outlook],
  ['transactions', 'Transactions', Transactions],
  ['recurring', 'Recurring', Recurring],
] as const;

/** Loads data for a page and reloads on demand; a 401 sends the user back to the sign-in screen. */
export function useData<T>(path: string) {
  const [state, set] = useState<{ data?: T; error?: string }>({});
  const load = useCallback(() => {
    api<T>(path).then((data) => set({ data })).catch((e) => (e instanceof Unauthorized ? window.dispatchEvent(new Event('signed-out')) : set({ error: e.message })));
  }, [path]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    api('/login', { method: 'POST', body: { password } }).then(onDone).catch((x) => setError(x.message));
  };
  return (
    <form className="login card" onSubmit={submit}>
      <h1>PFM</h1>
      <p className="muted">Sign in to see your finances.</p>
      <label>Password<input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!password}>Sign in</button>
    </form>
  );
}

function App() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [page, setPage] = useState(location.hash.slice(1).split('?')[0] || 'home');
  useEffect(() => {
    api('/me').then(() => setSignedIn(true)).catch(() => setSignedIn(false));
    const out = () => setSignedIn(false);
    const hash = () => setPage(location.hash.slice(1).split('?')[0] || 'home');
    window.addEventListener('signed-out', out);
    window.addEventListener('hashchange', hash);
    return () => { window.removeEventListener('signed-out', out); window.removeEventListener('hashchange', hash); };
  }, []);
  if (signedIn === null) return null;
  if (!signedIn) return <Login onDone={() => setSignedIn(true)} />;
  const Page = PAGES.find((p) => p[0] === page)?.[2] ?? Home;
  return (
    <>
      <header>
        <strong>PFM</strong>
        <nav>{PAGES.map(([id, name]) => <a key={id} href={`#${id}`} className={id === page ? 'on' : ''}>{name}</a>)}</nav>
        <button className="link" onClick={() => api('/logout', { method: 'POST' }).then(() => setSignedIn(false))}>Sign out</button>
      </header>
      <main><Page /></main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
