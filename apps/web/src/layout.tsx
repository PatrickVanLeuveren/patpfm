import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { ExperienceChoice, Layout } from '@patpfm/api-contract';
import { api } from './api';
import { useData } from './usedata';
import { t } from './i18n';

/**
 * The layout of who is signed in: the pages in the menu and the elements per page, in order. It
 * comes with `/api/me` and follows from the user's group, or is one made for them alone.
 */
const Current = createContext<Layout | null>(null);
export const LayoutProvider = Current.Provider;

/** An element of a page: as it is, or by whether the layout asks for its simple variant. */
type Part = ReactNode | ((simple: boolean) => ReactNode);

/**
 * The elements of a page as the user's layout has them: only the ones it shows, in its order, each
 * half a row or a whole one. An element with nothing to show takes no room, and a half one alone in
 * its row fills it. Without a layout every element is shown, in the order they are written.
 */
export function Arranged({ page, parts }: { page: string; parts: Record<string, Part> }) {
  const layout = useContext(Current);
  const shown = layout?.pages[page] ?? Object.keys(parts).map((id) => ({ id, width: 'full', variant: 'full' }));
  return (
    <div className="arranged" data-arranged={page}>
      {shown.map((e) => {
        const part = parts[e.id];
        if (part === undefined) return null;
        return (
          <div key={e.id} className={`slot ${e.width}`} data-element={`${page}.${e.id}`}>
            {typeof part === 'function' ? part(e.variant === 'simple') : part}
          </div>
        );
      })}
    </div>
  );
}

/** Whether the user's layout shows any of these elements of a page; without a layout it shows all. */
export function useShows(page: string, ids: string[]) {
  const shown = useContext(Current)?.pages[page];
  return !shown || shown.some((e) => ids.includes(e.id));
}

/** After the user chose how much they see: the menu, the screens and whatever shows the choice follow. */
export const EXPERIENCE_CHANGED = 'experience-changed';

/**
 * How much you see, at the top of every screen: the same four choices as under Preferences, one
 * click away, so trying another one costs nothing.
 */
export function ExperienceSwitch() {
  const { data, reload } = useData<ExperienceChoice>('/experience');
  useEffect(() => {
    window.addEventListener(EXPERIENCE_CHANGED, reload);
    return () => window.removeEventListener(EXPERIENCE_CHANGED, reload);
  }, [reload]);
  if (!data) return null;
  const choose = (type: string) =>
    api('/experience', { method: 'PUT', body: { type } })
      .then(() => window.dispatchEvent(new Event(EXPERIENCE_CHANGED)))
      .catch(() => {});
  const at = data.types.findIndex((g) => g.key === data.type);
  return (
    <label className="level-switch" title={data.types[at]?.description} data-experience-switch>
      <span className="level-bars" aria-hidden="true">
        {data.types.map((g, n) => (
          <i key={g.key} className={n <= at ? 'on' : ''} />
        ))}
      </span>
      <select value={data.type} aria-label={t('How much you see')} onChange={(e) => choose(e.target.value)}>
        {data.types.map((g) => (
          <option key={g.key} value={g.key}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// An administrator tries a layout on their own screens before giving it to anyone: it is kept in
// this tab only, and wins from their own layout until they stop.
const PREVIEW = 'layout-preview';
export interface LayoutPreview {
  name: string;
  layout: Layout;
}
export function previewedLayout(): LayoutPreview | null {
  try {
    const kept = sessionStorage.getItem(PREVIEW);
    return kept ? (JSON.parse(kept) as LayoutPreview) : null;
  } catch {
    return null;
  }
}
export function previewLayout(preview: LayoutPreview | null) {
  if (preview) sessionStorage.setItem(PREVIEW, JSON.stringify(preview));
  else sessionStorage.removeItem(PREVIEW);
  window.dispatchEvent(new Event('layout-preview'));
}

/** The strip that says the screens are a try-out of a layout, with the way back. */
export function PreviewNote({ name }: { name: string }) {
  return (
    <div className="preview-note" role="status" data-layout-preview>
      <span className="grow">{t('You are looking at the layout "{name}", as a user would see it.', { name })}</span>
      <a href="#layouts">{t('Back to the layouts')}</a>
      <button className="link" onClick={() => previewLayout(null)}>
        {t('Stop')}
      </button>
    </div>
  );
}
