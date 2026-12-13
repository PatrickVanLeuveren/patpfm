# Loans: three designs and the one we kept

This is about debts that are paid off to someone outside the app: a personal loan or revolving
credit from another lender, an energy-saving loan such as the Warmtefonds, study debt at DUO, or
money borrowed from family. The app does not lend money and does not provide these loans. What it
sees is the periodic repayment going out of the account (PSD2). The goal is to make those repayments
recognisable in the app: who the lender is, what the loan is for, what is left to repay, and when
the last payment comes. What is left, the rate and the term are not in the bank data. So the
question for each design is where those facts come from, and how far the app can go without giving
credit advice.

Every design uses the same example: the young technician living with their parents
(`working_home`). Two repayments go out by direct debit:
- *KredietBank*, a personal loan for the car. €194.90 a month at 7.9%, €4,968 left, paid since May 2025.
- *Flexkrediet Noord*, revolving credit. €50 a month at 9.9%, €1,380 drawn of a €2,500 limit.

Together that is €6,348 to repay and €244.90 a month. The lenders are made up. Elsewhere in the
example data, the starter has study debt at DUO and money to pay back to their parents, and the
family has a Warmtefonds loan for solar panels.

The prototypes are static pages with these figures. Open them in a browser:
[A](loans/loans-a.html), [B](loans/loans-b.html), [C](loans/loans-c.html).

## Design A: What you owe

A new page, *Debts*, lists every debt with its lender, what is left, the rate and the last payment.
It shows the total to repay, the total a month, a timeline to the debt-free date, and a *Pay off
faster?* slider. The slider shows what an extra repayment a month on the loan with the highest rate
would save in interest and time.

| Desktop | Phone |
|---|---|
| ![Design A on desktop](loans/a-desktop.jpg) | ![Design A on a phone](loans/a-phone.jpg) |

- For: the full picture in one place, with a clear debt-free date.
- Against:
  - Every debt has to be typed in before the page means anything.
  - "Pay extra on the loan with the highest rate" steers a choice between credit products, which is
    close to advice.
  - It is a separate page, and says little about the month ahead.

## Design B: Recognised on the repayment

A repayment becomes a loan on its recurring pattern. This is the same model as the mortgage, the
investment plan and the insurance.
- The app asks *Is this a debt you are paying off?*, what kind it is (personal loan, revolving
  credit, energy-saving loan, study debt, from family or friends), what is still to repay, and the
  rate.
- From then on it takes every repayment the bank shows off the balance. It shows what is left, how
  much of a payment is interest, the last payment and the interest still to pay.
- The forecast stops the payment after the last one.
- *Recurring* adds the repayments up.

| Step | Desktop | Phone |
|---|---|---|
| The question on the pattern | ![Design B asks](loans/b-desktop.jpg) | ![Design B asks, phone](loans/b-phone.jpg) |
| With the facts | ![Design B with the facts](loans/b-s3-desktop.jpg) | ![Design B with the facts, phone](loans/b-s3-phone.jpg) |

- For:
  - It works with the data there is, and asks for two figures from the lender's statement.
  - After that, the balance keeps itself up to date with each repayment.
  - The end of a loan lands in the outlook and free to spend.
  - It gives facts only.
- Against: the balance is only as good as the figure entered, and the rate the user types is
  assumed to stay the same.

## Design C: In your transactions

Each repayment in the transaction list carries a badge, for example *car loan · payment 20 of 48*,
with the split into interest and repayment and what is left. Home counts down to debt-free with a
ring, and a nudge celebrates milestones such as *Halfway on your car loan*.

| Desktop | Phone |
|---|---|
| ![Design C on desktop](loans/c-desktop.jpg) | ![Design C on a phone](loans/c-phone.jpg) |

- For: the most recognisable, because the loan is visible where the payment is.
- Against:
  - The badges need exactly the same facts as B, so it is not a way around asking for them.
  - The milestones are encouragement, not something to act on.
  - It says nothing about the month ahead, and a ring on Home competes with free to spend.

## How we chose

Scores from 1 (poor) to 5 (good), on the same criteria as for mortgages, investing and insurance.

| Criterion | Why it matters | A | B | C |
|---|---|:-:|:-:|:-:|
| Fits the core of the app | The app is about the month ahead: free to spend, the outlook and nudges | 2 | 5 | 3 |
| Works with the data there is | PSD2 gives the repayments, not the loan | 2 | 5 | 3 |
| Clear for 18–30 | Few terms, one thing to do | 3 | 5 | 4 |
| Makes the repayment recognisable | Lender, purpose, what is left, where the user sees it | 3 | 4 | 5 |
| Reuses what the app has | Patterns, purpose and end date, products, forecast changes, nudge rules | 2 | 5 | 3 |
| Stays clear of advice | Facts, no steering between credit products | 2 | 5 | 4 |
| Effort | Size of the change | 2 | 4 | 3 |
| **Total** | | **16** | **33** | **25** |

**We kept design B.** These points decided it:

1. It needs nothing the bank does not give, apart from what is left and the rate from the statement.
   After that, each repayment the bank shows comes off by itself, so the figure stays current.
2. It keeps the month ahead right. A loan without an end date stops in the forecast after its last
   payment, and the last payment is smaller. A loan with an end date, from the bank order or entered
   by the user, ends on that date. That covers the Warmtefonds loan from the earlier step, which
   already has *Solar panels* and an end date on its pattern.
3. It gives facts and no advice: what is left, the interest, the last payment. Which debt to pay off
   first is not for the app to say.
4. It is the same model as the other products. The purpose and end date that patterns already have
   are part of it.

What we took from the others:
- From A: the total to repay, the total a month and the debt-free date, on *Recurring*.
- From C: a *loan · car* tag on each repayment in the transaction list, so the loan is
  recognisable where the payment is.

What we left out:
- A's extra-repayment advice.
- C's ring and milestone gamification.

## What was built

| The question | The loan on its pattern |
|---|---|
| ![Is this a debt you are paying off? in the app](loans/built-ask.jpg) | ![The loan card in the app](loans/built-card.jpg) |

| What kind of debt | All repayments on Recurring |
|---|---|
| ![The loan form](loans/built-form.jpg) | ![Repayments on Recurring](loans/built-summary.jpg) |

| Revolving credit | The tag in Transactions |
|---|---|
| ![Revolving credit with its limit](loans/built-revolving.jpg) | ![A repayment tagged loan · car](loans/built-transactions.jpg) |

**The question.** Some outgoing patterns ask *Is this a debt you are paying off?*:
- a pattern in the *Loans* category;
- a pattern whose name or purpose has words such as *lening*, *loan*, *krediet*, *DUO*,
  *Warmtefonds*, *terugbetaling* or *paying back*.

A credit card bill, a mortgage or an insurance premium does not ask. *It is not* stops the
question, with undo.

**The form.**
- The kind of debt is ticked in advance from the name and purpose. The kinds are: personal loan,
  revolving credit, energy-saving loan, study debt, from family or friends, something else.
- Fields: what is still to repay (for revolving credit: what is drawn), the interest a year (empty
  means none), and for revolving credit the limit.
- *Fill in example figures* gives a usual rate for the kind. The balance is then what the payment
  repays up to the pattern's end date or over a usual term. For revolving credit the limit is the
  payment divided by 2%, and half of it is drawn.

**The card.**
- *Still to repay*: the balance given, less each repayment the bank shows after that day, each less
  its interest. A bar shows the payments made against all payments. For revolving credit it shows
  what is drawn against the limit, and what can be drawn again.
- *A payment*: how much of it is interest and how much is repayment.
- *Last payment*: from the pattern's end date if there is one, otherwise worked out from the
  balance, with the smaller last amount.
- *Interest still to pay* and *Paid so far* (from the bank).
- A note where it helps:
  - DUO sets the amount from your income, and what is left at the end is waived.
  - A mortgage lender counts 2% of a revolving credit limit as a cost.
  - An energy-saving loan can usually be repaid early without a fee.
  - The amount left after the end date when it does not add up.
  - A payment that does not cover the interest.

**The outlook.** The forecast lowers the last payment and then stops it, for loans without an end
date. *Changes ahead* on the pattern shows *Paid off*, and the outlook chart marks *Loan paid off*.

**The nudge.** Within a month of the last payment of a loan whose end is worked out from the
balance, once: *Your last payment to KredietBank 🎉*. A loan with an end date already gets the
nudge for the last payment of a pattern.

**Recurring and Transactions.**
- *Recurring* shows **Repayments**: each loan with its kind, purpose and last payment, the total to
  repay, the total a month, and *Debt-free in August 2029* when every loan has a last payment.
  Repayments the user has not told about yet are listed with *not told yet*.
- Recurring tags the pattern *loan*.
- *Transactions* tags each repayment *loan · car*, with the pattern's purpose.

**Example data.**
- The technician (`working_home`) now has the KredietBank car loan (since May 2025, purpose *Car*)
  and Flexkrediet Noord revolving credit (since May). They save €150 instead of €400 a month while
  they repay, so free to spend stays positive.
- The starter (`starter_shared`) has DUO study debt as a loan. The money paid back to the parents is
  left for the app to ask about.
- The family (`family_baby`) has the Warmtefonds loan for solar panels, with its end date.

The card ends with: *The debt as you entered it and the repayments your bank shows. The app does not
lend money and this is not advice: your lender's statement is what counts.*
