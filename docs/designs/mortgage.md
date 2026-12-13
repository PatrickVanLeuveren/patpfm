# Mortgages: three designs and the one we kept

The app reads bank transactions (PSD2). That shows the monthly payment to a lender, not the
mortgage itself: what is left to repay, the rate and when it is fixed until are not in the data. The
question for each design is therefore also where those facts come from.

Every design uses the same example: a mortgage at Hypotheekbank Nederland, €430,000 borrowed in
March 2022 over 30 years as an annuity, 1.90% fixed until 1 March 2027, a home worth €465,000. The
payment is €1,567.95 a month, about €376,000 is left. At what a new 10-year fixed rate costs in the
example (3.8%) the payment would rise by about €350 a month. The family persona (`family_baby`) pays
this mortgage.

The prototypes are static pages with the example figures. Open them in a browser:
[A](mortgage/mortgage-a.html), [B](mortgage/mortgage-b.html), [C](mortgage/mortgage-c.html).

## Design A: Mortgage statement

A page of its own, *Mortgage*, in the menu. It shows what a lender's statement shows: still to
repay, the payment split into interest and repayment, the rate and until when. Tabs for loan parts
and the payment schedule, a chart of the debt year by year, and the home with loan to value and equity.

| Desktop | Phone |
|---|---|
| ![Design A on desktop](mortgage/a-desktop.jpg) | ![Design A on a phone](mortgage/a-phone.jpg) |

- **For it:** complete, familiar from banking apps, one place to look.
- **Against it:** it needs the lender's data (loan parts, schedule, rate) that PSD2 does not give,
  so it is either empty or asks for a long form. It is a page you look at once a year and it
  connects to nothing else in the app: free to spend and the outlook do not change.

## Design B: Recognised from your payments, shown where it matters

No new page. The app already finds the monthly payment to the lender as a recurring pattern. On
that pattern it asks *Is this your mortgage?*. After a *yes* it asks for three facts from the
papers: still to repay, the rate and the date it is fixed until (the home value is optional).
From then on the mortgage shows up where the app already works:

- the pattern shows still to repay, the split of each payment, when you are mortgage-free and the loan to value;
- the outlook counts the new, higher payment from the date the fixed rate ends, with a marker on that day;
- a nudge six, three and one month before the fixed rate ends, with the new payment.

| Step | Desktop | Phone |
|---|---|---|
| The question on the pattern | ![Design B asks](mortgage/b-desktop.jpg) | ![Design B asks, phone](mortgage/b-phone.jpg) |
| With the facts | ![Design B with facts](mortgage/b-s3-desktop.jpg) | ![Design B with facts, phone](mortgage/b-s3-phone.jpg) |

- **For it:** works with the data there is (the payment) plus three facts anyone finds on the
  yearly statement. It changes what the app is for, the month ahead: the outlook and the nudge
  warn before the payment rises. It reuses recurring patterns, the forecast, outlook markers and
  nudge rules. It shows facts and the result of calculations, not advice.
- **Against it:** less complete than a statement (no loan parts, no schedule). The payment after
  the fixed rate is an estimate.

## Design C: Mortgage planner

A *Plan* page with sliders: the rate after the fixed period, an extra repayment (up to the 10%
a year without a fee) and the year to be mortgage-free. It shows the new payment, free to spend a
month, the interest until the end and the age you are mortgage-free, with a button to schedule the
extra repayment. A second tab, *I want to buy*, does the same for renters saving for a deposit.

| Desktop | Phone |
|---|---|
| ![Design C on desktop](mortgage/c-desktop.jpg) | ![Design C on a phone](mortgage/c-phone.jpg) |
| ![Design C with an extra repayment](mortgage/c-extra-desktop.jpg) | ![Design C with an extra repayment, phone](mortgage/c-extra-phone.jpg) |

- **For it:** engaging, answers "what if", and the renters' tab speaks to the 18–30 group.
- **Against it:** it needs the same facts as B and more. Sliders about extra repayment and the
  term come close to advice on a regulated product, and the outcome depends on tax rules (mortgage
  interest deduction) the app does not model. It is a tool to play with, not something that keeps
  the month ahead right.

## How we chose

Each design is scored from 1 (poor) to 5 (good) on what matters for this app.

| Criterion | Why it matters | A | B | C |
|---|---|:-:|:-:|:-:|
| Fits the core of the app | The app is about the month ahead: free to spend, the outlook and nudges | 2 | 5 | 3 |
| Works with the data there is | PSD2 gives the payment, not the product | 1 | 4 | 3 |
| Clear for 18–30 | Few terms, one thing to do | 3 | 5 | 3 |
| Leads to something to do | The user knows what to do and when | 2 | 4 | 4 |
| Reuses what the app has | Patterns, forecast, markers, nudge rules | 2 | 5 | 2 |
| Stays clear of advice | Facts and calculations, not a recommendation on a regulated product | 5 | 5 | 2 |
| Effort | Size of the change | 2 | 4 | 2 |
| **Total** | | **17** | **32** | **19** |

**We kept design B.** The deciding points:

1. It is the only design that changes free to spend and the outlook, which is what the app is for.
   The biggest risk for an owner is the day the fixed rate ends, and B warns months ahead and puts
   the new payment in the outlook.
2. It needs no data the bank does not give: three facts from the yearly statement, and example
   figures that fit the payment for anyone without papers at hand (the example data, or a demo).
3. It is built from parts that are there: the recurring pattern carries the product, the forecast
   uses the new amount from the date the rate ends, the outlook marks that day and a nudge rule warns.
   The same model will carry consumer loans, insurance and investing next.

What we took from the others: the split of a payment and the loan to value from A, and the
"what if the rate goes to …" from C as one optional field (the rate expected after the fixed
period) instead of sliders.

## What was built

| The question | The mortgage on its pattern |
|---|---|
| ![Is this your mortgage? in the app](mortgage/built-ask.jpg) | ![The mortgage card in the app](mortgage/built-card.jpg) |

![The outlook with the day the fixed rate ends](mortgage/built-outlook.jpg)

- A payment in the Mortgage category, or to a lender with *mortgage* or *hypotheek* in its name, asks *Is this your mortgage?*. *It is not* stops the question (with undo).
- The facts are still to repay, the rate and the date it is fixed until; home value and the rate
  after that are optional. *Fill in example figures* gives figures that fit the payment
  (1.9% fixed until the first of the month three months ahead, 25½ years left).
- The card shows still to repay, interest and repayment of each payment, mortgage-free (month and
  year), loan to value, and within a year of the end of the fixed rate the new payment.
- The forecast counts the new payment (an estimate, at the rate entered or 3.8%) from the day the
  rate ends. Outlook, Coming up and the pattern show it with a note; the outlook chart marks the day.
- A nudge *Your fixed rate ends on …* six, three and one month before, once each.
- Recurring tags the pattern *mortgage*.

The calculation treats the payment as an annuity (the usual Dutch form): interest is the balance
times the monthly rate, the rest is repayment, and the months left follow from the payment. The
new payment repays what is left on the day the rate ends over the months that remain.

## A savings mortgage (ROH + ROS)

*Added later, on request.* With a bank savings mortgage, the loan part is interest only (in Dutch:
*restschuld onder voorwaarden*, ROH). The rest of the payment goes into a blocked savings account
(*rekening onder voorwaarden*, ROS) that earns interest. That account has a target amount and a
target date. On the target date the money in it pays off the loan.

Three ways to fit it in were considered:

| | How | Verdict |
|---|---|---|
| 1. A second kind of product next to *mortgage* | Its own question, card and facts | Rejected. The user would have to tell two products apart that the bank statement calls the same thing, and the rate-end logic would be in two places. |
| 2. A way of repaying, inside the mortgage card (built) | *How is it repaid?* annuity or *interest only, with a blocked savings account*; the savings facts appear only for the second | Kept. One question and one card, and the same nudges and forecast. A household with two loan parts has a card on each pattern. |
| 3. The savings as an account in the app | Add the blocked account under Accounts, with its balance | Rejected. The account can't be read through PSD2 and can't be used. As an account it would count towards savings and net worth as if it were free money. |

What was built:

| The card, on track | Short of the target |
|---|---|
| ![Savings mortgage card](mortgage/built-savings-card.jpg) | ![Savings mortgage short of its target](mortgage/built-savings-short.jpg) |

![The facts form with the choice of how it is repaid](mortgage/built-savings-form.jpg)

- **Facts.**
  - The loan (which stays the same), its rate and how long that rate is fixed.
  - For the savings: what is in them now, their rate, the target amount and the target date.
  - *Fill in example figures* gives figures that fit the payment and are on track:
    - 3.9% on the loan and on the savings, fixed for two more years;
    - twelve years to go;
    - the savings at about 45% of the loan.
- **Calculation.**
  - Interest is the loan times the monthly rate. The rest of the payment is the deposit.
  - The savings grow each month by their interest plus the deposit, up to and including the payment
    in the month of the target date.
  - *What it really costs* is the interest paid minus the interest earned.
  - Loan to value counts the loan minus the savings.
- **On track or short.**
  - The card compares what the savings will hold with the target.
  - When short, it shows the deposit that would reach the target, and the loan that stays with its
    interest.
- **Forecast.**
  - When the fixed rate ends, only the interest changes; the deposit stays.
  - From the first payment after the target date, the payment stops when the loan is paid off.
    Otherwise it becomes interest on what is left.
  - The outlook marks *Paid off by savings* when that day falls within its range.
- **Nudge.** `mortgage_savings_target` comes a year and a month before the target date and says
  whether the savings will be enough.
- **Example data.** The family (*Married, a baby, own house*) now has two loan parts:
  - an annuity with Hypotheekbank Nederland, whose fixed rate ends in three months, so the nudge
    and the outlook marker show right away;
  - a savings mortgage with Spaarhypotheek Direct.

  Both are filled in with example figures.

Not done:
- A savings rate that changes together with the loan rate (common with bank savings mortgages; for
  now, enter the new savings rate yourself).
- Tax rules, such as the *kapitaalverzekering eigen woning* (KEW) exemption.
- The savings value as part of net worth.

## Four ways of repaying

*Added later, on request.* The facts form asks **How is it repaid?**, with four answers:

| | The payment | What the app adds |
|---|---|---|
| **Annuity** | The same every month: interest falls and repayment rises | Mortgage-free date; the payment stops after the last one |
| **Linear** | The same repayment every month: the payment falls a little each month | The monthly drop; each of the next 15 months gets its own amount in the forecast |
| **Interest only** | Interest only; optionally an end date when the whole loan is due at once | The amount due and what to set aside each month; the full amount in that month of the forecast; nudges 24, 12 and 3 months before |
| **Savings mortgage** | Interest only, plus a deposit into blocked savings | See the section above |

They fit the same model: one question and one card, with the rows that matter for the type. That is
the same reasoning that kept the savings mortgage inside the mortgage card. The repayment always
follows from today's payment and today's interest, so the bank data and the user's facts stay
consistent.

| The choice | Linear | Interest only with an end date |
|---|---|---|
| ![How is it repaid?](mortgage/built-types-form.jpg) | ![Linear mortgage card](mortgage/built-linear-card.jpg) | ![Interest-only mortgage card](mortgage/built-interest-only-card.jpg) |

The example family now has three loan parts, each with its own lender in the example data, because
the app finds patterns per lender:
- an annuity (Hypotheekbank Nederland);
- an interest-only part due at once in twenty years (Woningfonds Hypotheken);
- a savings mortgage (Spaarhypotheek Direct).
