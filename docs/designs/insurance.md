# Insurance: three designs and the one we kept

The app reads bank transactions (PSD2). For insurance that shows the premiums going to insurers,
and the bills an insurer collects besides, such as the health insurance deductible. The policy
itself (what it covers, the deductible, when it renews, next year's premium) is not in the data. The
question for each design is therefore where those facts come from, and how far the app can go
without giving insurance advice.

Every design uses the same example, the renting couple (`couple_renting`), with three premiums by
direct debit:
- *Zorgzeker*, health insurance, €152.80 a month. It went up from €144.95 on 1 January 2026, and the
  insurer's letter says €159.95 from 1 January 2027. Two deductible bills this year: €128.40 and €96.10.
- *AutoPolis Direct*, car insurance, €61.30 a month, renewing on 1 March 2027.
- *Verzekeraar Unie*, a home package (liability and contents), €21.90 a month.

That is €236 a month, €2,832 a year. The insurers are made up.

The prototypes are static pages with these figures. Open them in a browser:
[A](insurance/insurance-a.html), [B](insurance/insurance-b.html), [C](insurance/insurance-c.html).

## Design A: Policy overview

A tab *Insurance* with every policy: insurer, what it covers, the policy number, the premium per
month and year and the next renewal. Policy documents can be uploaded and read. A *Your cover*
block marks the insurance most people in a similar situation have (health, liability, contents,
car, travel, legal aid, disability) as there, unclear or missing, with the own risk of each.

| Desktop | Phone |
|---|---|
| ![Design A on desktop](insurance/a-desktop.jpg) | ![Design A on a phone](insurance/a-phone.jpg) |

- For: everything in one place; the totals are useful.
- Against: needs a lot of typing or document reading for facts the bank does not give, and the
  documents are sensitive. The cover check ("missing: disability") judges whether someone needs an
  insurance, which is advice on a financial product under the Wft and needs an AFM licence. It says
  little about the month ahead.

## Design B: Recognised from your payments

A premium becomes an insurance on its recurring pattern, the same model as the mortgage and the
investment plan. The app asks *Is this an insurance?* and what it covers. From the transactions it
shows the premium per year and how it changed. From the insurer's deductible bills it shows how much
of the deductible is used. With the new premium from the insurer's letter, the outlook counts with
it from that day. Health insurance renews on 1 January and can be switched until 31 December; other
policies get a renewal date. *Recurring* adds up all insurance premiums.

| Step | Desktop | Phone |
|---|---|---|
| The question on the pattern | ![Design B asks](insurance/b-desktop.jpg) | ![Design B asks, phone](insurance/b-phone.jpg) |
| With the facts | ![Design B with the facts](insurance/b-s3-desktop.jpg) | ![Design B with the facts, phone](insurance/b-s3-phone.jpg) |

- For: works with the data there is, and only asks for what the user can read in a letter. The new
  premium lands in the outlook and free to spend before it is collected. It states facts, never
  whether a cover is needed.
- Against: no policy details; whether something is covered stays with the policy terms.

## Design C: Yearly check-up

In December, the month to switch health insurance, a check-up goes through each insurance with a
question or two (deductible used? car worth more than €5,000? partner insured for liability too?),
estimates what changing could save, and offers *Compare health insurers*.

| Desktop | Phone |
|---|---|
| ![Design C on desktop](insurance/c-desktop.jpg) | ![Design C on a phone](insurance/c-phone.jpg) |

- For: leads to action at the moment it matters, and double cover is a real saving.
- Against: suggesting a higher deductible or less cover based on someone's answers is personal
  advice on insurance (Wft), and pointing to a comparison site is close to mediation. The savings
  need average premiums the app does not have. It happens once a year.

## How we chose

Scores from 1 (poor) to 5 (good), on the same criteria as for mortgages and investing.

| Criterion | Why it matters | A | B | C |
|---|---|:-:|:-:|:-:|
| Fits the core of the app | The app is about the month ahead: free to spend, the outlook and nudges | 2 | 5 | 3 |
| Works with the data there is | PSD2 gives premiums and bills, not policies | 1 | 5 | 2 |
| Clear for 18–30 | Few terms, one thing to do | 3 | 5 | 4 |
| Leads to something to do | The user knows what to do and when | 2 | 4 | 5 |
| Reuses what the app has | Patterns, products, forecast changes, nudge rules | 2 | 5 | 2 |
| Stays clear of advice | Facts, no judgement on whether a cover is needed, no mediation | 2 | 5 | 1 |
| Effort | Size of the change | 2 | 4 | 3 |
| **Total** | | **14** | **33** | **20** |

**We kept design B.** The deciding points:

1. It needs nothing the bank does not give: the premium and its changes and the deductible bills
   come from the transactions; what it covers and next year's premium are one tick and one amount.
2. It keeps the month ahead right: next year's premium counts in the outlook and free to spend from
   the day it applies, and the outlook chart marks that day.
3. It gives facts and no advice: what it costs, what changed, what is left of the deductible, when
   it renews. Whether a cover is needed, or a cheaper one exists, is not for the app to say.
4. It is the same model as the mortgage and the investment plan.

What we took from the others: the total of all premiums from A (on Recurring), and the December
moment from C as a nudge about next year's health premium and the chance to switch, without
judging whether to.

## What was built

| The question | The insurance on its pattern |
|---|---|
| ![Is this an insurance? in the app](insurance/built-ask.jpg) | ![The insurance card in the app](insurance/built-card.jpg) |

| What it covers | All insurance on Recurring |
|---|---|
| ![The insurance form](insurance/built-form.jpg) | ![The insurance total on Recurring](insurance/built-summary.jpg) |

- A pattern going out in an insurance category (*Insurance*, *Health insurance*, *Car insurance*),
  or to a name with *verzeker*, *insur*, *assur* or *polis* in it, asks *Is this an insurance?*.
  *It is not* stops the question (with undo).
- The form ticks what it probably covers (health, liability, contents, home, car, travel, legal
  aid, life, funeral, something else). Optional: a renewal date (not for health), the deductible a
  year, and a new premium with the day it applies. *Fill in example figures*: for health, the
  compulsory deductible and a premium 4.5% higher from 1 January; otherwise a renewal three months
  ahead.
- The card shows the premium per payment and per year and its last three changes (a new amount that
  stayed), the new premium with the difference per month and year, the deductible used this calendar
  year from bills named *eigen risico* or *deductible* (with a bar), and the renewal. For health it
  says you can switch until 31 December, and asks for next year's premium when none is given.
- The forecast uses the new premium from its date; *Changes ahead* on the pattern and the outlook
  chart (*New premium +€7/mo*) show it.
- Nudges: from 15 November, once a year for each health insurance, next year's premium (or a
  question for it) and that you can switch until 31 December; within 30 days of another
  insurance's renewal, once for each renewal day.
- *Recurring* shows **Insurance**: every premium found, the total a month and a year, and which
  ones the user has not told about yet. Recurring tags a pattern *insurance*.
- Pattern detection: an extra bill from the same counterparty between two regular payments, such as
  a deductible bill, no longer becomes part of the premium's pattern. Of two outgoing payments closer
  than half a period, the one nearer the usual amount stays, and the rhythm is found again without
  the other. (The €1,000 extra deposit to the investment plan now also stays out of its rhythm; it
  still counts as put in.)
- Example data:
  - The couple has deductible bills in April and September, Zorgzeker with next year's premium
    (€159.95), and AutoPolis Direct renewing on 1 March 2027. Verzekeraar Unie is left for the app
    to ask about.
  - The family has two adults on one health policy (a €770 deductible, €385 used), and a home package
    covering liability, contents, home and life that renews on 1 January.
  - The other personas have their premiums but have not said yet, so the app asks.

The card ends with *What your bank shows and the figures you entered. Not advice: your policy
terms decide what is covered.*
