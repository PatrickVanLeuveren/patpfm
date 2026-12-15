# The app in two languages

The app speaks English or Dutch to a user. A user chooses with the **NL / EN** button in the header
(or on the sign-in screen); the choice is kept with the user (`app_user.language`) and on the device.
The customer side is in both languages; the admin side (Calculations, Reporting, Care, Admin, the
rules under Nudges) and the manual are in English only.

## How it works

The code holds the **English text**, as a plain string, and passes it through a function. The Dutch
text is in `nl/`, under that same English text. Where there is no Dutch text the English one shows.

| | Web (`apps/web/src`) | Backend (`apps/backend/src`) |
|---|---|---|
| The functions | `t`, `plural`, `rich` from `i18n.tsx` | `t`, `plural`, `translate` from `i18n.ts` |
| The Dutch texts | `nl/<part>.ts`, listed in `nl/index.ts` | `nl/<part>.ts`, listed in `nl/index.ts` |
| Which language | the one of the page: fixed while it is open, changing it loads the page again | the one of the user the work is for (`language()` in `language.ts`): a request runs in the language of who is signed in, `recompute` in that of the user it brings up to date |
| Amounts and dates | `money`, `day`, … from `api.ts` follow the language | `money`, `money0` from `values.ts` follow it; for a date use `locale()` from `language.ts` |

```tsx
t('Cancel')
t('{amount} of {target} saved', { amount: money(g.balance), target: money(g.target) })
plural(n, '{n} goal', '{n} goals')
rich('Change it under <a>Nudges</a>, or keep <b>{amount}</b>.', {
  a: (text) => <a href="#nudges">{text}</a>,
  b: (text) => <b>{text}</b>,
  amount: money(1000),
})
```

Rules:

- **The text is the key.** Write it as a plain string: no `${…}` inside `t`, a `{name}` where a
  value goes. A whole sentence is one text; never glue a sentence together from pieces, because the
  word order differs in Dutch. Values that are themselves text (a state, a kind) are translated first
  and then passed in.
- A text that is chosen from a table is wrapped where the table is written (`{ reached: t('Reached') }`),
  so the check can find it. In the web app `t` works anywhere, also outside a component: the Dutch
  texts are loaded before the app starts.
- In the web app **everything a customer reads** goes through `t`: text between tags, `title`,
  `placeholder`, `aria-label`, `alt`, what `confirm` and `prompt` ask, messages set from code.
  What is not a text stays as it is: class names, keys, links, `data-…`, what is sent to the API.
- In the backend, what a route or a step **writes for a user** goes through `t`: a refusal with a
  value in it, a sentence in an answer, the title and body of a nudge. A fixed refusal
  (`{ error: 'Not found' }`) and the `errorMessage`s of the contract need no `t`: they are looked up
  when the answer leaves, so they only need their Dutch text in `nl/`. What is stored is stored in
  the language of that moment (a nudge in the inbox stays as it was written).
- What tests, logs and administrators read stays English.
- A new text gets its Dutch one in the same change. `apps/backend/test/language.test.ts` checks
  that every text has one with the same `{names}` and `<tags>`, that the same text has one Dutch
  text everywhere, and that no customer screen shows text outside `t`. To see what a file needs:
  `node apps/backend/test/texts.mjs apps/web/src/goals.tsx` (`bare`: on a screen outside `t`;
  `dynamic`: built with `${…}`; `suspect`: reads like a sentence, look whether a user sees it).

## How the Dutch reads

Write as a Dutch banking app for people of 18 to 30 would: informal (**je / jij / jouw**, never *u*),
short, plain words, no anglicisms where a common Dutch word exists. Sentence case, as in the English.
Amounts and dates are formatted by the helpers, never typed out.

| English | Dutch |
|---|---|
| free to spend | vrij te besteden |
| financial month | financiële maand |
| payday | betaaldag |
| nudge / Nudges | seintje / Seintjes |
| Home, Pay, Insights | Home, Betalen, Inzicht |
| Outlook, Picture | Vooruitblik, Totaalbeeld |
| Transactions, Recurring | Transacties, Terugkerend |
| Goals, goal | Doelen, doel |
| savings pot, pot | spaarpotje, potje |
| pattern (a recurring payment the app found) | patroon |
| suggestion | suggestie |
| budget | budget |
| category | categorie |
| merchant | winkel (when it is a shop), otherwise bedrijf |
| counterparty | tegenpartij |
| current account, savings account | betaalrekening, spaarrekening |
| balance | saldo |
| income, expenses, spending | inkomen, uitgaven |
| fixed costs | vaste lasten |
| set aside | opzijzetten |
| safety buffer | buffer |
| milestone, pace | mijlpaal, tempo |
| on track, ahead, behind | op schema, voor op schema, achter op schema |
| transfer (noun / verb) | overboeking / overboeken |
| payment request | betaalverzoek |
| direct debit | automatische incasso |
| scheduled payment | geplande betaling |
| subscription | abonnement |
| mortgage, loan, debt | hypotheek, lening, schuld |
| interest, interest rate | rente, rentepercentage |
| insurance, cover | verzekering, dekking |
| investments | beleggingen |
| net worth | vermogen |
| allowances (zorgtoeslag, huurtoeslag) | toeslagen |
| tax return | belastingaangifte |
| life event | levensgebeurtenis |
| trip | reis |
| challenge, streak | uitdaging, reeks |
| review (of a month) | terugblik |
| Ask | Vraag |
| receipt | bon |
| tag | label |
| Preferences | Voorkeuren |
| Manual | Handleiding |
| sign in, sign out | inloggen, uitloggen |
| Save, Cancel, Remove, Edit, Add, Back, Close | Opslaan, Annuleren, Verwijderen, Bewerken, Toevoegen, Terug, Sluiten |
