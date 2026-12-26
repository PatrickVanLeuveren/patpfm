## For administrators

The pages with an amber outline in the menu are the admin side: the building blocks and the reports. They are kept apart from what a customer uses. Who sees them is set under Admin.

## Calculations

Calculations are your own numbers, built from blocks. No formulas needed.

- **The list** shows the calculations that come with the app and the ones you made. Open one to see or change it.
- **The canvas**: drag blocks from the palette, connect an output to an input, and fill in the settings of each block (a period, a category, an account). The result is shown live at the bottom of each block and for the whole calculation.
- **The palette** is grouped: *Your money* (spending, income, balance, average balance, balance trend, savings rate, bills that did not fit, usual spending per day), *Your goals*, *Your habits*, *What is coming* (projected and lowest balance, expected payments), *Numbers*, *Math* and *Logic*. Point at a block in the palette (or move to it with the keyboard) to see what it gives and how it is worked out: which payments count, over which days, and what is left out. Plain arithmetic and logic only say what they do. On the canvas, rest the pointer on a block's title for a moment to see the same explanation beside the block; it stays away while you drag.
- **Average balance** and **Balance trend per month** work on the accounts in free to spend, or on all your accounts (savings too); the trend looks back 3, 6 or 12 months. **Fixed costs per month**, **Regular income per month**, **Expected payments** and **Expected income** can be limited to categories, for example only housing or only insurance.
- **Usual spending per day** has three settings: over how many full months (3, 6 or 12), as a typical month (one expensive month does not count heavily) or the average over all the days, and which spending: day-to-day without fixed costs, fixed costs only, all spending, essentials or everything but essentials. Fixed costs are recurring payments, and payments in the categories of fixed costs (housing, phone, health insurance, childcare, car insurance and road tax, subscriptions, loans and taxes) or to a merchant marked as a subscription, also before they are a pattern. Left as they are, it is the number free to spend uses: day-to-day spending in a typical month of the last six. A month counts when the bank data covers at least nine tenths of it; the month the data starts in is left out when it starts later, so it gives no value until there is a full month.
- **Months of bank data** (under *Numbers*) gives how many full months of bank data there are, counted as *What it needs* counts them. Use it when a calculation should work something out another way while the history is short: connect it to **Compare** (for example *is at least* 3) and that to the *If* of **If … then … else**, with the usual way in *Then* and the way for little history in *Else*. Where the whole calculation should wait for the data, use *What it needs* instead.
- **Try it on someone else**: a calculation has to work for everyone, also for someone who just
  started. Above the result, choose an **example person** instead of *your own data*, and how much
  bank data they have: two years, six months, two months, three weeks or none yet. Every block and
  the result then show what they would be for that person, and the part *What it needs* says whether
  they have it. The person is made up for each try (it takes a second or two) and gone right after:
  your own data is not used or changed, and they never get a nudge. Saving works the same as always.
- **A limit on data**: a calculation is worked out for every user it is shown to, so it may read data in 40 places at most, counting the calculations it uses. One that reads more is not saved and says so; use fewer data blocks, or one block over a longer period instead of several.
- **Named outputs**: a calculation can give several values a name, to show together.
- **Versions**: saving makes a new version; the earlier ones are kept.
- **Widgets**: show the result of a calculation as a tile on Home, Insights or Outlook. Choose the calculation, the place and how it is shown, optionally with a colour that depends on a check (for example red below zero).

## Nudge rules

Under Nudges → Rules you decide when a nudge is sent and what it says.

1. **When**: on a schedule (each day, week or month) or when something happens (income comes in, a payment is missed, a transfer fails, a preference changes, a bill is covered or cannot be covered, a goal milestone, and more).
2. **Only if**: one or more checks on a calculation, such as *free to spend is below 100* or *bills that did not fit in the last 30 days is 3 or more*.
3. **Message**: a title and a text. Insert values with the placeholders listed under the text, such as `{{value}}`, `{{name}}` or `{{amount}}`.
4. **How often**: every time the condition holds, or only when it becomes true; with a number of days to wait before it may fire again.

*Try it on today's numbers* shows whether the rule would fire now and what the message would be. A rule can be switched off without removing it.

## Reporting

Reporting shows what the app worked out, what set it off, and what it told the outside world.

- **What was worked out, and why**: each time a user was brought up to date, with the cause, the steps, the numbers and the nudge rules that were checked.
- **How the predictions are made**, **Rounds over all users**, **Results that changed** and **Latest stored results**.
- **Nudges sent**.
- **Messages the app publishes**: the events for other systems, such as transfer requests and push requests, with whether they were published yet.

## Care

Care explains what users want to know about their money, how the app answers it, and how well that works out.

- **Questions and answers**: the eleven questions, the screen that answers each, and a score over all users. Each question has two scores: *The app's answer* (the app found the income, has a prediction, put payments in the right category) and *How users fare* (no days below zero, goals on pace, spending within the usual). A question can score high on the first and low on the second: then the app answers it, yet users are not better off.
- Three questions are only scored for the users they apply to: *What do I owe, and when am I rid of it?* (users with a loan), *Are we square?* (users who split a payment or were asked to pay) and *Can I afford this step?*. The line under a question says for how many users it counts.
- The scores also read how the app is used: categories the user had to correct, recurring payments that came on the day and for the amount the app expected, nudges followed or put away, nudge rules that were silenced, and the answers users gave to *Did this help?* under a nudge. *Do I keep my spending in hand?* works without a budget: it compares this month's spending with the usual by this day.
- **Financial stress**: how the app is built to take money stress away, and how that is measured.
- **Who we do well for**: groups of users by characteristics, their share of all users, and their score against the average.
- **Score per user**: 0 to 100 per question and in total, with the indicators behind it and the side each belongs to.

## Layouts

Who sees what. Every user is in one of four groups, by how much they want to see: *Just the basics*, *Staying on track*, *Planning ahead* and *Everything*. A group gets a layout: the pages in the menu and the elements on each page, in order. Only administrators can change this.

- **User groups**: who each group is for, how many users it has, and the layout it gets. Choose another layout for a group and all its users follow.
- **Layouts**: four come with the app, one per group, and stay as they are. *Make a copy* to get one of your own. Under *Menu*, tick the pages and put them in order. Under Home, Pay, Insights, Outlook, Picture, Recurring and Goals, tick the elements, put them in order with the arrows or by dragging, and choose half a row or a whole one; free to spend and the accounts can also be *simple*: the figure without what is behind it. The page is drawn as boxes next to the list. On Pay the form itself is always there: you choose and order the cards next to it, and whether *Sent lately* is under it. The other pages (Mortgage, Investments, Transactions, Nudges) are in or out of the menu as a whole.
- **Try it on my screens**: shows your own screens in the layout, in this browser tab only, until you press *Stop* in the strip at the top. Nothing is saved by trying.
- **Users**: the group of each user and who chose it: the app (from what the user has, when they were added), the user (under Preferences) or an administrator. *What the app sees* says why, and offers the group the app would choose now when that differs.
- **A layout for one person**: *Make one for … alone* gives a user a copy of their group's layout that only they get. Arrange it under *Layouts*. When that user later chooses a group themselves, they get the screens of that group.
- A layout only arranges and hides. A page that is not in the menu still opens from a link, and what a user may read is the same in every layout.
- A layout that a group uses cannot be removed; give the group another one first. When a layout of one person is removed, they go back to the layout of their group.

## Admin

- **Users**: who can sign in, their role, and whether the admin pages are shown to everyone or to administrators only.
- **Transfer requests**: publish waiting requests and answer as the bank (accept, execute, reject) to try the whole flow.
- **Processes in Camunda** (when the installation is connected to Camunda): which processes are deployed, how many events wait to be sent, what the processes reported back, with a link to each in Operate. *Tasks for you* counts the tasks waiting in Tasklist, with a link: a transfer the bank has not answered for a few hours (four by default) becomes a task *Check the transfer with the bank*. Look into it with the bank, then choose whether the user hears that it takes longer than usual, or keep waiting. The task closes by itself when the bank answers; if it still has not after the same time again, a new task comes. In *Transfer requests* the *Process* column shows what Camunda concluded about each transfer; *≠ app* means Camunda and the app ended differently, a sign that an event got lost on the way.
- **Data feeds**: enter the records by hand that will later arrive from other systems (transactions, balances, announced payments).
