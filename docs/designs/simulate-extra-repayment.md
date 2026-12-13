# Simulating an extra mortgage repayment as processed

*Added on request.* The app never moves money. *Repay extra* opens Pay filled in for the lender; the
user confirms and the bank carries it out. After that the lender takes the money off the balance, in
its own time and by its own rules: a lower payment over the same term, or the same payment and done
sooner. Until the user fills in the new balance from the lender, the mortgage card and the outlook
still use the old one. The request was a switch that shows the payment as processed, on the
mortgage balance and on the monthly costs.

## The options

| | How | Verdict |
|---|---|---|
| A. Lower the balance by itself | When the bank shows a payment to the lender outside the monthly pattern, take it off `facts.balance` straight away | Rejected. It changes the figures the user took from their papers without the lender saying so. The lender decides when it is processed, whether a fee applies and what happens to the payment. It cannot be undone, and the app would claim to know what it does not. |
| B. A switch on the mortgage card (built) | The card lists what was paid extra since the balance was filled in. *Show it as processed by your lender* puts it off the balance; *lowers the payment* or *shortens the term* says what the lender does. As filled in and processed side by side; with the switch on the card and the outlook use the processed figures. The facts stay as they are | Kept. It uses what was really paid, it is plainly marked *simulated*, it can be switched off at any moment, and it ends by itself once the lender's new balance is filled in. |
| C. A what-if calculator | A field on the card: type an amount and see what repaying it would do | Rejected. It does not use the payment that was made, so nothing reaches the outlook, and the question was about a payment already sent. The extra repayment offer already shows what repaying would save before paying. |

How each scored (1 to 5, higher is better):

| | Honest about what is known | Uses the real payment | Outlook follows | Reversible | Effort to build |
|---|---|---|---|---|---|
| A | 1 | 5 | 5 | 1 | 4 |
| B | 5 | 5 | 5 | 5 | 3 |
| C | 4 | 1 | 1 | 5 | 4 |

## What was built

| Paid extra, switch off | Switched on: a lower payment |
|---|---|
| ![Switch off](simulate-extra/built-off.jpg) | ![A lower payment](simulate-extra/built-on.jpg) |

| Or a shorter term | On a phone |
|---|---|
| ![A shorter term](simulate-extra/built-term.jpg) | ![On a phone](simulate-extra/built-phone.jpg) |

- **What counts as paid extra** (`apps/backend/src/simulate.ts`, `mortgageExtras`). Booked payments
  to the lender's account (the account of the monthly payment) that are not part of the pattern and
  came in after the facts were last saved. Saving the lender's new balance therefore ends the
  simulation by itself. Through Pay or from the user's own bank app makes no difference.
- **Processed** (`processed`):
  - annuity, *lowers the payment*: the same number of payments; the payment falls in step with the
    balance, rounded up so the term never gets longer;
  - annuity, *shortens the term*: the same payment, fewer payments;
  - linear: *lowers the payment* spreads the lower balance over the same months; *shortens the
    term* keeps the repayment. Either way the interest falls;
  - interest only: the interest on what was paid stops; the choice makes no difference and is not
    shown;
  - savings mortgage: not simulated. The lender puts extra money in the blocked savings by its own
    rules; the card says to fill in the new savings balance;
  - paid more than is left: paid off.
- **Interest still to pay** (`interestLeft`): month by month until repaid, at the expected rate
  after the fixed period, the same as the card's other figures. Shown before and after, with the
  difference.
- **Stored** in `financial_product.simulate` (`{ on, mode }`), set with
  `PUT /api/recurring/{id}/simulate`. It does not touch `updated_at`, from which extra payments
  count.
- **With the switch on**, the card shows *simulated*, the processed balance with what it was, and
  the view (interest, repayment, mortgage-free, the payment after the fixed rate) of the processed
  mortgage. The outlook counts the new payment from the next one, with the note *simulated: your
  extra repayment as processed by your lender*, and the later changes (the end of the fixed rate,
  paid off) from the processed figures. The extra repayment offer uses the processed balance too.
- **Default** off, with *lowers the payment*: most lenders lower the payment unless asked otherwise.
