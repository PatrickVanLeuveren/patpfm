# Payment requests: splitting a payment, and reminding the other person

*December 2026.* This document covers what was built and why. It also answers two questions from
the request: could the app nudge the other person when they use patpfm too, and which legal rules
apply.

## What was built

- **Split a payment** (transaction detail): people with a share and an optional account number, a
  note on what it was for, and the date you expect the money back. The shares can't add up to more
  than the payment.
- **Only your share counts.** `transaction.shared_out` holds what others pay back. Rollups, budgets,
  tag totals and the day-to-day forecast use `amount − shared_out`, so Insights, Budgets and tags
  show your own spending.
- **What's still owed is an expected income.** Each open share becomes a `forecast_item` with source
  `payment_request`, labelled *Sam pays you back*. It shows in Coming up and the Outlook. Free to
  spend, bill cover and the "running short" measure leave it out until the money arrives. Money a
  friend owes you is less certain than a salary, and counting on it would make you short when they
  pay late.
- **Repayments are recognised.** A match needs all three:
  - an incoming payment of exactly the share's amount;
  - booked after the split payment;
  - from the account number you entered, or from a name that fits in the counterparty or the
    description. *Sam* fits *S. de Jong*. A payment-request app pays from its own account with the
    payer's name in the description, so the description counts too.

  A matched payment goes under *Paid back to you*, a transfer category, so it is not income. Less
  sure candidates are only offered for manual linking, because a wrong automatic link is worse than
  one click. **Not this payment** remembers the refusal, so that payment is never linked again.
- **Two reminders, no more.** The nudge `payment_request_due` fires on the expected day and once more
  a week later. After two weeks the share drops out of the forecast but stays under *Owed to you*,
  until you mark it paid or let it go. **Let it go** makes that part your own spending again.
  `payment_request_paid` says when someone paid back and what is still to come.
- **The reminder is sent by you.** *Pay → Owed to you* writes the text: amount, what it was for,
  the date and your IBAN. You send it yourself through the phone's share sheet or the clipboard.
  The app never contacts the other person.
- **Example data.** *First job, sharing a flat* has a birthday dinner split with two friends:
  - Lotte has paid back.
  - Jesse is two days late, so that reminder fires right away.

  *Studying, renting a room* has a house dinner split with two housemates: one has paid back, one
  is still to come.

## Could the app nudge the other person if they use patpfm too?

Technically yes. The app already has everything needed on the receiving side: nudges, push
messages and a Pay screen that can be filled in. The difficulty is not technical. Three designs
were considered:

| | How it works | Verdict |
|---|---|---|
| **A. You send it yourself** (built) | The app writes the text; you send it in WhatsApp, Signal or a text message. | No data about the other person leaves your account. Works whether or not they use patpfm. |
| **B. A request link** (built, see below) | The text carries a link with a one-time token. Without patpfm the link opens a plain page with the amount and IBAN. If they use patpfm and choose *Add to my app*, the request lands in their app: their Coming up shows the payment, and their own nudges remind them. | Recommended. The receiver decides, so nobody's membership is revealed and nothing arrives unasked. |
| **C. Find them in the app** (by IBAN, phone number or name) | The app looks up whether the person is a user and sends the nudge straight to them. | Rejected. Any lookup tells the sender whether someone uses a finance app, which is personal information about that person. It also opens the way to unwanted messages. |

Option B as it was planned (what was built, and where it differs, follows below):
1. The link holds only a random token. Amount, name and note are stored with the request and
   shown only to whoever opens the link.
2. Accepting it is opt-in. The request's data enters the receiver's account only when they choose
   *Add to my app*, and they can delete it.
3. Reminders to the receiver come from their own app, under their own nudge settings. The sender
   sees only *seen* and *paid* when the receiver allows it.
4. The receiver can mute a sender. There are at most two reminders per request, and nothing more
   after *Let it go*.
5. Paying stays with the receiver's bank. The app fills in Pay; it does not move the money (see
   PSD2 below).

## Request links as built

The reminder can now carry a link. **Pay → Owed to you → Remind or settle → Add a link** asks for
the name to show on it (*Noor*, not the household's name) and puts the link at the end of the
reminder text. **Withdraw** ends it; *Open the link again* brings back the same link.

![The page someone without patpfm sees](payment-requests/link-page.jpg)

**The page** (`/r/{token}`) is plain: who asks, the amount, the account number, the description to
use and the date. *Pay from your own bank app. This page takes no payments, and opening it tells
{name} nothing.* There is no promotion and no sign-up button. Someone signed in to patpfm gets
**Add to my app** with one box, off by default: *Let {name} see that it is in my app*. Someone
not signed in gets a small *Sign in* link that brings them back to the page afterwards. Once the
request is withdrawn, paid or let go, the page says so (410), without the amount.

![The page in the dark](payment-requests/link-page-dark.jpg)

**The person asking** sees the link under the share, and *in their app since …* only when the
receiver ticked the box. Opening the link is never reported.

![The asker's card with the link](payment-requests/link-asker.jpg)

**The person asked** finds it under **Pay → Asked of you**: who, how much, for what, by when, the
account number and the description. **Pay** fills in the payment form; the app does not move the
money. *Paid another way*, *Not paying it* and *Mute {name}* are always there, and a request can be
opened again or removed under *Lately*. Coming up and the Outlook show it as *Pay back {name}*
(*asked of you*). When a payment goes out of exactly the amount to that account number, it is
marked paid by itself. Their own nudge rule *A payment someone asked of you* reminds them on the
date and once more a week later, at most twice, and never after they muted the sender.

![Asked of you](payment-requests/link-asked.jpg)
![Asked of you on a phone](payment-requests/link-asked-phone.jpg)

### Choices made along the way

| Question | Options | Chosen, and why |
|---|---|---|
| How is the page made? | (1) a route in the app's own JavaScript; (2) a small page the server writes | **(2)**. It works without loading the app, it can't show anything of the app by accident, and it gets a strict content policy: no scripts at all, no outside resources, not in frames, not indexed, not cached, no referrer. |
| What is in the link? | (1) a random token stored with the link; (2) a random token stored as a hash; (3) the link's id with a signature from the server's secret | **(3)**. Nothing secret is stored, a guessed or changed link fails the signature, and *Open the link again* gives the same link, so a text already sent keeps working. The price: changing `SESSION_SECRET` breaks the links sent before (as it signs everyone out). |
| What does the sender see? | (1) *seen* and *paid*, as planned; (2) only *in their app*, and only when the receiver says so | **(2)**. *Seen* is information about the receiver they did not choose to give; a page view is not consent. Paid shows anyway when the money arrives on the sender's side. |
| When does a change reach the receiver? | (1) at their next recompute; (2) straight away | **(2)**. When the asker withdraws, lets it go, marks it paid or splits again, the receivers who added it are brought up to date at once, so their Coming up never shows a payment nobody asks for any more. |
| How certain is it in the receiver's outlook? | the same as other expected payments (0.6–0.9) | **0.8**: they have been asked and said yes by adding it, but the date is theirs to choose. |
| What can the receiver stop? | delete one request; mute one sender; turn off the nudge rule | **All three.** Mute is per sender, survives resetting the example data, and hides the *Add to my app* button on that sender's pages. |

Splitting the payment again removes its links, as it replaces the shares. Requests from someone
whose account was removed stay with the receiver, without the mute option.

## Legal rules that apply

**Privacy (GDPR / AVG).**
- Names and account numbers of the people you split with are personal data of people who are not
  users. The household exemption covers you, the user, but not whoever runs the app. Recital 18
  says the GDPR still applies to controllers that provide the means for such personal use. So the
  installation's operator is controller for this data.
- What follows from that, and how it is met:
  - **Minimisation.** Only the name you type and an optional IBAN are stored. No phone numbers and
    no contact lists are read.
  - **Storage limitation.** The data goes with the transaction: removed on *Start again* and when
    the account is deleted.
  - **Purpose.** It is used only to recognise repayments and write your reminder, never for
    anything else.
  - **Legal basis.** Legitimate interest (Art. 6(1)(f)): you keep track of money you are owed, and
    the impact on the other person is small, because nothing is sent to them and nothing is
    disclosed.
  - **Informing them.** Art. 14 normally requires informing people whose data was not collected
    from them. Art. 14(5)(b) (disproportionate effort) applies here, because the app has no contact
    with them. Mention this in the privacy statement.
- For option B, nobody's data is shared with another user without their own action. A lookup as in
  option C would need prior consent from everyone who could be found, and the existence of such a
  consent would itself reveal membership. That is why C is rejected.

**Payment services (PSD2 / Wft, supervised by DNB).**
- Showing an IBAN and amount, or a link to a licensed payment-request provider (iDEAL, Wero), needs
  no licence.
- A *Pay now* button that starts a payment from the receiver's bank account through patpfm is a
  payment initiation service. That needs a DNB licence, or a licensed partner, with strong customer
  authentication.
- patpfm's Pay is emulated with a pretend bank. A real version would go through such a partner.
- The app never holds money for others. Collecting money and passing it on would make it a payment
  institution, or bring it close to holding client funds.

**SEPA Request-to-Pay.** The EPC's SRTP scheme standardises payment requests between banks and
providers. Joining it means going through a scheme participant. It is the route if requests should
also reach people at banks without patpfm, but it adds nothing for friends splitting a bill.

**Unwanted messages (Telecommunicatiewet art. 11.7, ePrivacy).** The spam rules cover commercial
messages. A reminder from one friend to another is not one. The app must therefore never add its
own promotion, such as *Join patpfm*, to a reminder or a request page: then the message would
become commercial. Option A meets this because you send the text. In option B the page stays free
of promotion.

**Debt collection.**
- Between friends there is no collection procedure. The app adds no costs, interest or threatening
  wording, and stops after two reminders.
- The *Wet incassokosten* (art. 6:96 BW) caps collection costs on consumer debts. Since April 2024
  the *Wet kwaliteit incassodienstverlening* requires registration for anyone who collects debts
  for others as a business. A tool where you remind people yourself is neither. An app that sent
  reminders on your behalf, possibly for a fee, would need checking against both.

**Abuse.** Requests can be used to pressure people. Hence: two reminders at most, a friendly
fixed text, *Let it go* always within reach, and in option B a mute per sender and no requests to
people who did not accept one.

## Not done yet

- Splitting an incoming payment, for when you received money on behalf of others.
- Partial repayments.
