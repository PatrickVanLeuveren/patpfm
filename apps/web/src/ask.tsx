import { useEffect, useRef, useState } from 'react';
import type { AskAnswer, AskExamples } from '@patpfm/api-contract';
import { api } from './api';
import { t } from './i18n';
import { useData } from './usedata';

/** What was asked since the page was opened: kept while the app is open, so a link and back shows it again. Never stored. */
let asked: AskAnswer[] = [];
export const forgetAsked = () => {
  asked = [];
};

/**
 * Ask: a question in plain words, answered from your own figures. The app recognises everyday
 * questions itself; anything else becomes a search in your transactions.
 */
export function AskPage() {
  const examples = useData<AskExamples>('/ask');
  const [answers, setAnswers] = useState(asked);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const last = useRef<HTMLDivElement>(null);
  useEffect(() => {
    asked = answers;
    last.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [answers]);
  const ask = (q: string) => {
    if (!q.trim() || busy) return;
    setBusy(true);
    api<AskAnswer>('/ask', { method: 'POST', body: { question: q.trim().slice(0, 200) } })
      .then((a) => {
        setAnswers((all) => [...all.slice(-19), a]);
        setQuestion('');
        setError('');
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const starters = answers.at(-1)?.more.length ? answers.at(-1)!.more : (examples.data?.examples ?? []);
  return (
    <div className="ask-page" data-ask>
      <div className="page-head">
        <div>
          <h1>{t('Ask')}</h1>
          <p className="muted">
            {t(
              'Ask about your money in your own words. The answer comes from your own figures, inside the app: no question or figure goes anywhere else, and questions are not kept.',
            )}
          </p>
        </div>
      </div>
      {answers.map((a, i) => (
        <div className="ask-turn" key={i} ref={i === answers.length - 1 ? last : undefined}>
          <p className="ask-q">{a.question}</p>
          <section className={`card ask-a ${a.understood ? '' : 'unsure'}`} data-answer={a.understood ? 'yes' : 'no'}>
            <p>{a.text}</p>
            {a.facts.length > 0 && (
              <dl className="ask-facts">
                {a.facts.map((f) => (
                  <div key={f.label}>
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {a.links.length > 0 && (
              <p className="row">
                {a.links.map((l) => (
                  <a key={l.href} className="button" href={l.href}>
                    {l.label} ›
                  </a>
                ))}
              </p>
            )}
          </section>
        </div>
      ))}
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <input
          value={question}
          maxLength={200}
          autoFocus
          aria-label={t('Your question')}
          placeholder={t('What did I spend on groceries last month?')}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button className="primary" disabled={busy || !question.trim()}>
          {t('Ask')}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {starters.length > 0 && (
        <p className="ask-more">
          <span className="muted small">{answers.length ? t('Or ask:') : t('For example:')}</span>
          {starters.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </p>
      )}
      {answers.length > 0 && (
        <p>
          <button
            type="button"
            className="link small"
            onClick={() => {
              setAnswers([]);
            }}
          >
            {t('Clear')}
          </button>
        </p>
      )}
    </div>
  );
}
