import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Term as TermText, Terms } from '@patpfm/api-contract';
import { api } from './api';
import { t } from './i18n';

/** The texts are the same for everyone and do not change while the app is open: asked for once. */
let texts: Promise<TermText[]> | null = null;
const load = () =>
  (texts ??= api<Terms>('/terms')
    .then((r) => r.terms)
    .catch(() => {
      texts = null;
      return [];
    }));

/**
 * A ? next to a term on a screen: tap it for what the term means, in a few sentences, with the
 * way to the screen that shows your own and to Ask for more.
 */
export function Term({ id }: { id: string }) {
  const [term, setTerm] = useState<TermText | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    load().then((all) => setTerm(all.find((x) => x.id === id) ?? null));
    const away = (e: MouseEvent) =>
      !box.current?.contains(e.target as Node) && !text.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open, id]);
  return (
    <span className="term" ref={box} data-term={id}>
      <button
        type="button"
        className="term-ask"
        aria-expanded={open}
        aria-label={t('What does this mean?')}
        title={t('What does this mean?')}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        ?
      </button>
      {/* On the page itself, not inside the card: a card can clip or move what is fixed to the screen. */}
      {open &&
        term &&
        createPortal(
          <span className="term-text" role="dialog" aria-label={term.name} ref={text}>
            <b>{term.name}</b>
            <span>{term.text}</span>
            <span className="term-links">
              {term.link && (
                <a href={term.link.href} onClick={() => setOpen(false)}>
                  {term.link.label} ›
                </a>
              )}
              <button type="button" className="link" onClick={() => setOpen(false)}>
                {t('Close')}
              </button>
            </span>
          </span>,
          document.body,
        )}
    </span>
  );
}
