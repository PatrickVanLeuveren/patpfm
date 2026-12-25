import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Me, NudgeInbox, NudgeView } from '@patpfm/api-contract';
import { api, setTimeZone } from './api';
import { language, LANGUAGES, switchLanguage, t, type Language } from './i18n';
import '@fontsource-variable/plus-jakarta-sans';
import { Nudges } from './nudges';
import { Goals } from './goals';
import { Preferences } from './preferences';
import { Prediction } from './prediction';
import { FreeToSpendExplain } from './explain';
import { Manual } from './manual';
import { Logo } from './logo';
import { adoptLook, changeLook, useLook } from './look';
import { PushToasts } from './cover';
import { Picture } from './picture';
import { MortgagePage } from './mortgagepage';
import { InvestmentsPage } from './investmentspage';
import { Pay } from './pay';
import { isAdminPage } from './adminmark';
import { TransactionDetail } from './tx';
import { MerchantPage } from './merchantpage';
import { SharedPage } from './sharedview';
import { TripPage } from './trips';
import { AskPage, forgetAsked } from './ask';
import { ReviewPage } from './review';
import { Home, Insights, Outlook, Recurring, Transactions } from './pages';
import { ExperienceSwitch, LayoutProvider, PreviewNote, previewedLayout } from './layout';
import './style.css';

const PAGES = [
  ['home', t('Home'), '🏠'],
  ['pay', t('Pay'), '💸'],
  ['insights', t('Insights'), '📊'],
  ['outlook', t('Outlook'), '🔮'],
  ['picture', t('Picture'), '🧭'],
  ['mortgage', t('Mortgage'), '🏡'],
  ['investments', t('Investments'), '📈'],
  ['transactions', t('Transactions'), '🧾'],
  ['recurring', t('Recurring'), '🔁'],
  ['goals', t('Goals'), '🎯'],
  ['nudges', t('Nudges'), '🔔'],
] as const;
/** The admin side: building blocks and reports, kept apart from what a customer uses. */
const ADMIN_PAGES = [
  ['calculations', 'Calculations', '🧮'],
  ['reporting', 'Reporting', '📋'],
  ['care', 'Care', '🫶'],
  ['layouts', 'Layouts', '🧩'],
  ['admin', 'Admin', '⚙️'],
] as const;

// The admin side loads when it is opened: most users never do, and the calculation editor brings a
// large drawing library with it.
const Calculations = lazy(() => import('./calc').then((m) => ({ default: m.Calculations })));
const Reporting = lazy(() => import('./reporting').then((m) => ({ default: m.Reporting })));
const Care = lazy(() => import('./care').then((m) => ({ default: m.Care })));
const Layouts = lazy(() => import('./layouts').then((m) => ({ default: m.Layouts })));
const Admin = lazy(() => import('./admin').then((m) => ({ default: m.Admin })));

const route = () => {
  const [page, sub] = location.hash.slice(1).split('?')[0].split('/');
  return { page: page || 'home', sub };
};

/** Signed in from a payment request link (/?r=token): back to the request, to add it. */
const backToRequest = () => {
  const r = new URLSearchParams(location.search).get('r');
  if (!r || !/^[A-Za-z0-9_-]{44}$/.test(r)) return false;
  location.replace(`/r/${r}`);
  return true;
};

/** The other language, to switch to. */
const OTHER = LANGUAGES.find(([key]) => key !== language)!;
/** Set when the language was chosen on the sign-in screen: it then goes with the user, instead of the user's own replacing it. */
const PICKED = 'language-picked';
/** After signing in: the language the user has, or the one just chosen on the sign-in screen, kept with them. */
function settleLanguage(theirs: Language) {
  if (theirs === language) return sessionStorage.removeItem(PICKED);
  if (!sessionStorage.getItem(PICKED)) return switchLanguage(theirs);
  sessionStorage.removeItem(PICKED);
  api('/language', { method: 'PUT', body: { language } }).catch(() => {});
}
function LanguageSwitch({ signedIn }: { signedIn: boolean }) {
  const [code, name] = OTHER;
  const change = () => {
    if (!signedIn) {
      sessionStorage.setItem(PICKED, '1');
      return switchLanguage(code);
    }
    api('/language', { method: 'PUT', body: { language: code } })
      .then(() => switchLanguage(code))
      .catch(() => {});
  };
  // In the language it switches to: whoever needs it may not read the one that is on.
  return (
    <button
      type="button"
      className="icon lang"
      lang={code}
      title={name}
      aria-label={name}
      onClick={change}
      data-language
    >
      {code.toUpperCase()}
    </button>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    api('/login', { method: 'POST', body: { password, name } })
      .then(onDone)
      .catch((x) => setError(x.message));
  };
  return (
    <form className="login card" onSubmit={submit} data-login>
      <h1 className="logo">
        <Logo size={56} />
        pfm<i>.</i>
      </h1>
      <p className="muted">{t('Your money, minus the stress. Sign in to pick up where you left off.')}</p>
      <label>
        {t('Name')} <span className="muted small">{t('(leave empty if you are the owner)')}</span>
        <input autoCapitalize="none" autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t('Password')}
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!password}>
        {t('Sign in')}
      </button>
      <LanguageSwitch signedIn={false} />
    </form>
  );
}

function App() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [{ page, sub }, setRoute] = useState(route());
  const { dark } = useLook();
  // A layout an administrator is trying on their own screens, until they stop.
  const [preview, setPreview] = useState(previewedLayout);
  useEffect(() => {
    const tried = () => setPreview(previewedLayout());
    window.addEventListener('layout-preview', tried);
    return () => window.removeEventListener('layout-preview', tried);
  }, []);
  useEffect(() => {
    api<Me>('/me')
      .then((m) => {
        setMe(m);
        setTimeZone(m.timeZone);
        settleLanguage(m.language);
        adoptLook(m.look);
        setSignedIn(true);
      })
      .catch(() => setSignedIn(false));
    const out = () => {
      forgetAsked();
      setSignedIn(false);
    };
    const hash = () => setRoute(route());
    window.addEventListener('signed-out', out);
    window.addEventListener('hashchange', hash);
    return () => {
      window.removeEventListener('signed-out', out);
      window.removeEventListener('hashchange', hash);
    };
  }, []);
  // A link to a part of a page or to what a nudge is about (#pay/scheduled, #goals/<goal id>,
  // #mortgage/<loan part id>) scrolls to the element with id "pay-scheduled", "goals-<goal id>"…
  // once the page has loaded it, and marks it for a moment so the eye finds it. Recurring opens the
  // payment itself (#recurring/<id>), so it has no such element.
  useEffect(() => {
    if (!sub) return;
    let tries = 0;
    let moved = false;
    let unmark = 0;
    const timers: number[] = [];
    const later = (f: () => void, ms: number) => timers.push(window.setTimeout(f, ms));
    const own = () => (moved = true);
    const MOVES = ['wheel', 'touchmove', 'keydown', 'mousedown'] as const;
    for (const e of MOVES) window.addEventListener(e, own, { passive: true });
    // Something short (a loan part's row) in the middle, with what is around it; a card at the top.
    const go = (el: HTMLElement) => {
      el.scrollIntoView({ behavior: 'smooth', block: el.offsetHeight < innerHeight / 3 ? 'center' : 'start' });
      el.classList.remove('arrived');
      void el.offsetWidth; // starts the mark again
      el.classList.add('arrived');
      clearTimeout(unmark);
      unmark = window.setTimeout(() => el.classList.remove('arrived'), 2600);
    };
    // Cards above it that are still loading push it down: wait until it stays put (at most 1.5 s).
    let at = NaN;
    let still = 0;
    const find = () => {
      const el = document.getElementById(`${page}-${sub}`);
      if (!el) {
        if (tries++ < 40) later(find, 100);
        return;
      }
      const y = el.getBoundingClientRect().top + scrollY;
      still = Math.abs(y - at) < 2 ? still + 1 : 0;
      at = y;
      if (still < 3 && tries++ < 15) return later(find, 100);
      go(el);
      // Something that loads later still pushes it out of sight: bring it back, unless the user scrolls already.
      const away = () => {
        const r = el.getBoundingClientRect();
        return r.top < 56 || (r.height < innerHeight - 140 ? r.bottom > innerHeight - 80 : r.top > innerHeight / 3);
      };
      for (const ms of [800, 1800]) later(() => !moved && away() && go(el), ms);
    };
    later(find, 0);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(unmark);
      for (const e of MOVES) window.removeEventListener(e, own);
    };
  }, [page, sub]);
  // Unread count for the badge: refreshed on navigation and when the inbox is opened.
  const [unread, setUnread] = useState(0);
  const [inbox, setInbox] = useState<NudgeView[]>([]);
  useEffect(() => {
    if (!signedIn) return;
    const load = () =>
      api<NudgeInbox>('/nudges')
        .then((d) => {
          setUnread(d.unread);
          setInbox(d.items);
        })
        .catch(() => {});
    load();
    window.addEventListener('nudges-seen', load);
    return () => window.removeEventListener('nudges-seen', load);
  }, [signedIn, page]);
  // Whether there is a mortgage or an investment plan, for the menu: again after each move and when one is added.
  useEffect(() => {
    if (!signedIn) return;
    const load = () =>
      api<Me>('/me')
        .then(setMe)
        .catch(() => {});
    load();
    window.addEventListener('products-changed', load);
    window.addEventListener('experience-changed', load);
    return () => {
      window.removeEventListener('products-changed', load);
      window.removeEventListener('experience-changed', load);
    };
  }, [signedIn, page]);
  if (signedIn === null) return null;
  if (!signedIn)
    return (
      <Login
        onDone={() =>
          backToRequest() ||
          api<Me>('/me').then((m) => {
            setMe(m);
            setTimeZone(m.timeZone);
            settleLanguage(m.language);
            adoptLook(m.look);
            setSignedIn(true);
          })
        }
      />
    );
  if (backToRequest()) return null;
  const showAdmin = !!me?.adminParts;
  const adminArea = isAdminPage(page, sub);
  const link = ([id, name, icon]: readonly [string, string, string], adm = false) => (
    <a
      key={id}
      href={`#${id}`}
      className={`${id === page && (adm || id !== 'nudges' || !sub) ? 'on' : ''} ${adm ? 'adm' : ''}`}
      title={adm ? t('{name} (admin)', { name }) : undefined}
    >
      <span className="nav-icon">{icon}</span>
      <span
        className={
          id === 'calculations' ? 'long' : id === 'transactions' ? 'long tx' : id === 'investments' ? 'long inv' : ''
        }
      >
        {name}
      </span>
      {id === 'nudges' && unread > 0 && <b className="badge">{unread}</b>}
    </a>
  );
  // The menu is the one of the user's layout: its pages, in its order. A page that is not in it still
  // opens from a link (a nudge, a card on Home); Mortgage and Investments need something to show.
  const layout = (showAdmin && preview?.layout) || me?.experience.layout || null;
  const menu = layout ? layout.nav.flatMap((id) => PAGES.filter((p) => p[0] === id)) : [...PAGES];
  const links = (
    <>
      {menu
        .filter(([id]) =>
          id === 'mortgage' ? !!me?.products.mortgage : id === 'investments' ? !!me?.products.investment : true,
        )
        .map((p) => link(p))}
      {showAdmin && (
        <>
          <span className="nav-sep" aria-hidden="true" />
          {ADMIN_PAGES.map((p) => link(p, true))}
        </>
      )}
    </>
  );
  return (
    <>
      <header className={adminArea ? 'admin-area' : ''}>
        <a href="#home" className="logo" aria-label={t('PFM, to Home')}>
          <Logo />
          pfm<i>.</i>
        </a>
        <nav>{links}</nav>
        <ExperienceSwitch />
        <span className="who muted small">{me?.name}</span>
        <a
          className={`icon ${page === 'ask' ? 'on' : ''}`}
          href="#ask"
          title={t('Ask: a question about your money, in your own words')}
          aria-label={t('Ask')}
        >
          💬
        </a>
        <a
          className={`icon ${page === 'preferences' ? 'on' : ''}`}
          href="#preferences"
          title={`${me?.name ? `${t('Signed in as {name}.', { name: me.name })} ` : ''}${t('Preferences: your safety buffer and other settings')}`}
        >
          👤
        </a>
        <a
          className={`icon help ${page === 'help' ? 'on' : ''}`}
          href="#help"
          title={t('Manual: how the app works')}
          aria-label={t('Manual')}
        >
          ?
        </a>
        <button
          className="icon"
          title={dark ? t('Switch to light') : t('Switch to dark')}
          onClick={() => {
            changeLook({ mode: dark ? 'light' : 'dark' }).catch(() => {});
          }}
        >
          {dark ? '☀️' : '🌙'}
        </button>
        <LanguageSwitch signedIn />
        <button
          className="link"
          onClick={() =>
            api('/logout', { method: 'POST' }).then(() => {
              forgetAsked();
              setSignedIn(false);
            })
          }
        >
          {t('Sign out')}
        </button>
      </header>
      <main className={page === 'calculations' && sub ? 'wide' : ''}>
        {showAdmin && preview && !adminArea && <PreviewNote name={preview.name} />}
        <LayoutProvider value={layout}>
          <Suspense fallback={<p className="muted">{t('Loading…')}</p>}>
            {page === 'pay' ? (
              <Pay />
            ) : page === 'insights' ? (
              <Insights />
            ) : page === 'outlook' ? (
              <Outlook />
            ) : page === 'picture' ? (
              <Picture products={me?.products} />
            ) : page === 'mortgage' ? (
              <MortgagePage />
            ) : page === 'investments' ? (
              <InvestmentsPage />
            ) : page === 'transactions' ? (
              sub ? (
                <TransactionDetail key={sub} id={sub} />
              ) : (
                <Transactions key={location.hash} />
              )
            ) : page === 'recurring' ? (
              sub ? (
                <Prediction key={sub} id={sub} />
              ) : (
                <Recurring />
              )
            ) : page === 'review' ? (
              <ReviewPage key={sub ?? 'last'} period={sub} />
            ) : page === 'ask' ? (
              <AskPage />
            ) : page === 'trips' && sub ? (
              <TripPage key={sub} id={sub} />
            ) : page === 'merchant' && sub ? (
              <MerchantPage key={sub} id={sub} />
            ) : page === 'goals' ? (
              <Goals />
            ) : page === 'calculations' ? (
              <Calculations sub={sub} dark={dark} />
            ) : page === 'nudges' ? (
              <Nudges sub={sub} admin={showAdmin} />
            ) : page === 'reporting' ? (
              <Reporting sub={sub} />
            ) : page === 'care' ? (
              <Care sub={sub} />
            ) : page === 'layouts' ? (
              <Layouts role={me?.role ?? 'user'} />
            ) : page === 'admin' ? (
              <Admin role={me?.role ?? 'user'} />
            ) : page === 'shared' ? (
              <SharedPage />
            ) : page === 'preferences' ? (
              <Preferences />
            ) : page === 'help' ? (
              <Manual sub={sub} admin={showAdmin} />
            ) : page === 'free-to-spend' ? (
              <FreeToSpendExplain />
            ) : (
              <Home />
            )}
          </Suspense>
        </LayoutProvider>
      </main>
      <PushToasts items={inbox} />
      <nav className="tabbar">{links}</nav>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
