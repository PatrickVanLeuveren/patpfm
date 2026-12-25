# apps/web

Web app (React + TypeScript, built with Vite and served by the backend). It calls the endpoints
in [docs/api.md](../../docs/api.md) directly. For the routes in `packages/api-contract` it takes the
types of what it sends and gets from there (`import type` only); shared tokens from
`packages/design-tokens` are planned.

| Files in `src/` | Screens |
|---|---|
| `main.tsx`, `app.tsx`, `api.ts`, `style.css` | The start (loads the texts of the user's language, then the app); shell, navigation, sign-in, theme and the language switch; the fetch helper, dates and amounts; all styling |
| `i18n.tsx`, `nl/` | The app in English or Dutch: `t`, `plural` and `rich` give the Dutch text of an English one from `nl/<part>.ts`. See [docs/language.md](../../docs/language.md) |
| `usedata.ts`, `paylink.ts` | `useData` (load from the API, reload, sign out on a 401) and `useAction` (a button that calls the API); the link that opens Pay filled in, and where a nudge's action goes |
| `pages.tsx`, `widgets.tsx`, `charts.tsx`, `explain.tsx` | Home, Insights, Outlook, Transactions, Recurring; widgets and the tiles of pinned calculations; charts; free to spend explained |
| `picture.tsx` | Picture: the financial situation over time |
| `mortgagepage.tsx` | Mortgage: every loan part, the totals and how it comes down per year |
| `homebuy.tsx` | Buying a home worked out in the plan of the life event: what you can borrow, the costs of buying, the own money needed and the monthly costs with a term life insurance (`HomePurchase`); after buying, adding the mortgage and the term life insurance (`AfterBuying`) |
| `lifeevents.tsx` | Life events on Goals: moving in together, buying a home, a wedding or a baby, planned or past, each with its plan (what to save for, made into goals, what changes every month, with your own amounts, and what to arrange, ticked off); the app's question when it sees signs of a bought home, which leads into adding the mortgage |
| `productstart.tsx` | Adding a mortgage, investments or an insurance: the payment to pick (`StartProduct`) and the buttons on Picture (`AddProducts`) |
| `nextstep.tsx` | *One step to turn it around* on Outlook and *Your income varies* on Home |
| `allowances.tsx` | The check on Home, *Money you may be missing*: care, rent and childcare allowance, the student travel product and the tax return, with what the app sees, a link to where it is arranged and the buttons that close a line for the year |
| `afford.tsx` | "Can I afford this?" on Outlook: an amount and a day, the answer with the lowest balance that follows, and planning it as a one-off payment |
| `yearahead.tsx` | The year ahead on Outlook: per month what a usual month leaves over, with the monthly changes of life events from the month they start, a chart and a table |
| `investroom.tsx` | Room to invest, on Investments before there is a plan: savings minus goals minus a buffer of three months of spending, why it is not time yet, and how to start |
| `parts.tsx` | Divide a payment over categories, on the page of a transaction: the parts with their category and amount, and what stays in the payment's own category |
| `receipt.tsx` | The photo of the receipt on the page of a transaction: take or choose one, made smaller in the browser before it is sent, see, replace and remove it |
| `merchantpage.tsx` | The page of one merchant (`#merchant/<id>`): what you paid there this month and this year, per month, what recurs there and the latest payments. Opened from Top merchants on Insights and from the merchant of a payment |
| `trips.tsx` | Trips: the card on Insights with the trips and the form to add one, and the page of one trip with what it cost, per day, per category and its largest payments |
| `networth.tsx` | *What you own and what you owe* on Picture: the two sides with their totals, and the form for what the app cannot see |
| `term.tsx` | The ? next to a term on a screen (`<Term id="buffer" />`): what it means in a few sentences, from `/api/terms` |
| `ask.tsx` | Ask: the page behind 💬 with the question box, the answers with their figures and links, and examples to start from |
| `comingup.tsx` | Coming up on Home, shown three ways: the list, incomes and payments side by side with their totals, and the next 30 days as a strip of bars |
| `sharedview.tsx` | The page Shared (`#shared`): asking someone to share accounts, answering a question, choosing your accounts, the view of the chosen accounts together and stopping. Also the card on Home that leads to it |
| `subscriptions.tsx` | The subscriptions card on Recurring: cost per month and year, price rises, the question whether you still use one, how to cancel and marking it as cancelled, and the free trials with the form to add one. `cadence.ts` holds the names of how often a payment comes |
| `pots.tsx` | Savings pots: the card on Goals that divides each savings account over the goals kept in it and pots without a target, with the forms to add a pot and move money |
| `challenges.tsx` | Challenges: the card at the bottom of Goals with what runs, what can be started and how the earlier ones ended |
| `review.tsx` | The review of a month or a year: the page, the card on Insights that leads to it, and the picture to share, drawn in the browser |
| `investmentspage.tsx` | Investments: the index funds behind the plans, the split of each deposit, worth against put in, the spread by fund, asset class and region, and the value over time against what was put in |
| `tx.tsx`, `merchant.tsx`, `prediction.tsx` | Details of a transaction, a merchant and a prediction |
| `goals.tsx`, `budgets.tsx`, `nudges.tsx` | Goals, budgets per category, nudges and nudge rules |
| `public/promo/` | The page at `/promo`: the two films and the two brochures, served as they are, without signing in. How they are made is in `docs/promo` on the branch `claude/hopeful-babbage-z29oaf` |
| `art.tsx` | Pictures: illustrations for nudges, the widgets at the top of a screen (`measureArt`) and empty screens (`public/images/illustrations`), the photos of *Your month in moments* in Insights (`public/images/moments`), the example households in Preferences (`public/images/profiles`), and the bike on a recurring payment for a bike (`public/images/products`) |
| `preferences.tsx`, `accounts.tsx` | Preferences, accounts and their bank connections, starting again with example data |
| `manual.tsx`, `guide.ts`, `manual.md`, `manual-admin.md` | The user guide behind **?**: the page with its contents and search; how the text is read (chapters, blocks, bold, italic, code and links), without React so a test can load it; the text itself. The guide may use only the Markdown `guide.ts` reads: `apps/backend/test/guide.test.ts` checks that, and that its links go to a chapter |
| `layout.tsx` | The layout of who is signed in: `<Arranged page parts>` draws the elements of a page that the layout shows, in its order and width, and passes whether an element is asked for in its simple variant. Also the list at the top of every screen that switches how much you see (`ExperienceSwitch`), trying a layout on your own screens (kept in the tab) and the strip that says so |
| `calc.tsx`, `reporting.tsx`, `care.tsx`, `layouts.tsx`, `admin.tsx`, `adminmark.tsx` | The admin side: the visual calculation editor (React Flow), Reporting, Care, Layouts (the groups of users, the layouts with their menu and elements per page, and who gets which), users, accounts and data feeds |

The admin side is loaded when it is opened (`lazy` in `app.tsx`), so a customer's first load does
not carry it. A customer screen therefore never imports from `calc.tsx`, `reporting.tsx`, `care.tsx`,
`layouts.tsx` or `admin.tsx`: what both sides use goes into a file of its own, as `usedata.ts` and `paylink.ts`.

`pnpm dev` starts Vite with `/api` proxied to `http://localhost:3000` (override with `API_URL`);
`pnpm build` writes `dist/`, which the backend serves.
