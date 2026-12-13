# Extra repayment in the suggestions

*Added on request.* The app already suggests what to do with money that is free: when **extra money
comes in** (a bonus, a tax refund) it offers to move a share to savings, and when **money is left
over before payday** it offers to sweep it to savings. Neither looked at debts. For a household
that pays 9.9% on revolving credit while its savings earn about 1.5%, repaying extra is often the
better use of that money. The question was how to bring that into the suggestions.

## The options

| | How | Verdict |
|---|---|---|
| A. A standing *repay your debt* suggestion | A new measure that shows whenever there is a debt with a rate well above savings and money in the savings account: "move €X from savings to KredietBank" | Rejected. It would push people to empty the savings that are their cushion, and it nags every day about a debt they chose. The money it talks about is not free money. |
| B. A second choice in the offers that already move free money (built) | Next to *Move €X to savings* in *Extra money came in* and *Left over before payday*: *Or repay €X extra on [the debt that costs the most]*, with what it saves. The answer opens Pay filled in for the lender; the extra repayment is recognised when it is booked | Kept. It only uses money the app already called free (above the buffer, or the share of a windfall the user set), at the moment the user decides about it, and it reuses the loan and mortgage facts and Pay. |
| C. A debt payoff planner | A page with all debts, an *avalanche* or *snowball* order and a slider for a monthly extra amount, with the date each debt is gone | Rejected for now. Much more to build and to fill in; it was already design C for loans and was not chosen there. It plans, while the request was about the suggestions. |

How each scored (1 to 5, higher is better):

| | Uses only free money | Right moment | Effort for the user | Fits what exists | Effort to build |
|---|---|---|---|---|---|
| A | 1 | 2 | 4 | 3 | 4 |
| B | 5 | 5 | 4 | 5 | 4 |
| C | 3 | 2 | 2 | 2 | 1 |

B wins on every point but one.

## What was built

| The offer, with the repayment next to savings | Pay, filled in for the lender |
|---|---|
| ![Extra money came in, with the repayment](extra-repayment/built-offer.jpg) | ![Pay filled in](extra-repayment/built-pay.jpg) |

![The loan after the extra repayment](extra-repayment/built-loan.jpg)

- **Where.** In the widget *Extra money came in* (Home, Goals) and in *Left over before payday*
  (Home, Goals), under *Move to savings*. The same amount as the savings offer: the share of the
  extra money, or what stays above the buffer until payday.
- **Which debt** (`apps/backend/src/extra.ts`). From the loans and mortgages whose facts are filled in:
  - only when the rate is at least one percentage point above what the savings earn: the rate the
    user filled in (*Interest your savings earn*, in the offer itself or under Preferences), or else
    worked out from the interest the bank paid on the savings accounts in the last year, or else an
    assumed 1.5%. The offer says which;
  - consumer loans first, the highest rate first: their interest is not deductible;
  - then a mortgage, up to what most lenders let you repay without a fee in a calendar year: 10% of
    the loan, counted on what is left now, less what was repaid extra this year through the offer;
  - never study debt at DUO (what is left at the end is waived and the rate is low), a loan without
    interest, or a savings mortgage (the savings already pay it off).
- **What it saves**, keeping the same payment:
  - loans and annuity mortgages: the interest and the payments left with and without the extra
    repayment (the same payoff calculation as the loan card);
  - linear mortgages: the same with a fixed repayment a month;
  - interest-only mortgages: the interest a month less, and until the end date when there is one.
- **Fees and remarks.** A personal loan may cost at most 1% of what is repaid early (0.5% in the
  last year); the offer shows that maximum. Revolving credit and energy-saving loans are free to
  repay. For a mortgage: the fee-free part left this year, that mortgage interest is usually
  deductible so the gain is a little smaller, and to change the balance when the lender confirms it.
- **The answer.** *Repay €X extra* notes the answer (`measure_action` with `action` `repay` and the
  debt), so the offer goes away like the other answers. It opens Pay with the lender's name, account
  (from the bank data), the amount and *Extra repayment …* filled in. The user checks it and
  confirms with their password, as for any payment. When the account is not known, the app says to
  pay it at the lender.
- **Recognised afterwards.** For a loan, a payment to the same account of the lender that is not
  one of the regular repayments counts as an extra repayment: it comes off what is left in full (no
  interest period), and the card shows *Repaid extra*. The last payment and the interest still to
  pay follow. For a mortgage the user changes the balance.
- **Preference.** *Offer extra repayments on debts* (on by default) under Preferences → Saving.
- **Example data.** The lenders in the example households now show their (made-up) account on the
  direct debit, as a real collection does, so the flow can be tried end to end: in *Working,
  living at home*, extra money goes to Flexkrediet Noord at 9.9%.

Not done:
- Moving money from savings to a debt (option A); a payoff planner (option C).
- Recognising an extra mortgage repayment from the bank data: the mortgage balance is the user's.
