/** Answers and explanations: Ask, the glossary, the review, measures, categories, the picture. */
export const answers: Record<string, string> = {
  // ── The categories (reference.ts): every level, as `Category.name` has them ──
  Income: 'Inkomen',
  Salary: 'Salaris',
  Benefits: 'Uitkeringen en toeslagen',
  'Other income': 'Overig inkomen',
  Living: 'Wonen en leven',
  Housing: 'Wonen',
  Rent: 'Huur',
  Energy: 'Energie',
  Water: 'Water',
  'Internet and TV': 'Internet en tv',
  Groceries: 'Boodschappen',
  Phone: 'Telefoon',
  Health: 'Gezondheid',
  'Health insurance': 'Zorgverzekering',
  Pharmacy: 'Apotheek',
  Transport: 'Vervoer',
  Car: 'Auto',
  Fuel: 'Brandstof',
  'Car insurance': 'Autoverzekering',
  'Road tax': 'Wegenbelasting',
  Maintenance: 'Onderhoud',
  Parking: 'Parkeren',
  'Public transport': 'Openbaar vervoer',
  Leisure: 'Vrije tijd',
  'Eating out': 'Uit eten',
  Restaurants: 'Restaurants',
  Takeaway: 'Afhalen en bezorgen',
  Coffee: 'Koffie',
  Subscriptions: 'Abonnementen',
  'Hobbies and sport': 'Hobby en sport',
  Holidays: 'Vakantie',
  Shopping: 'Winkelen',
  Clothing: 'Kleding',
  Electronics: 'Elektronica',
  'Online shopping': 'Online winkelen',
  Finance: 'Geldzaken',
  Loans: 'Leningen',
  Taxes: 'Belastingen',
  Transfers: 'Overboekingen',
  'Between own accounts': 'Tussen eigen rekeningen',
  Other: 'Overig',
  'Cash withdrawals': 'Geldopnames',
  Uncategorised: 'Geen categorie',
  Investing: 'Beleggen',
  Mortgage: 'Hypotheek',
  Children: 'Kinderen',
  Childcare: 'Kinderopvang',
  Study: 'Studie',
  Bike: 'Fiets',
  'Going out': 'Uitgaan',
  'Home and furniture': 'Huis en inrichting',
  Insurance: 'Verzekeringen',
  'Paid back to you': 'Aan jou terugbetaald',

  // ── Names the queries give to what has none (recurring.ts) ──
  'Transfer from own account': 'Overboeking van eigen rekening',
  'Transfer to own account': 'Overboeking naar eigen rekening',
  Unknown: 'Onbekend',
  Planned: 'Gepland',
  'A payment': 'Een betaling',
  'A recurring payment': 'Een terugkerende betaling',

  // ── Ask (ask.ts): the questions to start from ──
  'What did I spend on groceries last month?': 'Wat heb ik vorige maand uitgegeven aan boodschappen?',
  'How much can I still spend?': 'Hoeveel kan ik nog uitgeven?',
  'Can I afford €200?': 'Kan ik €200 uitgeven?',
  'Can I afford €100?': 'Kan ik €100 uitgeven?',
  'What is coming up?': 'Wat komt eraan?',
  'What are my fixed costs?': 'Wat zijn mijn vaste lasten?',
  'What is a direct debit?': 'Wat is een automatische incasso?',
  'What did I spend on {category} this year?': 'Wat heb ik dit jaar uitgegeven aan {category}?',
  'What did I spend this year?': 'Wat heb ik dit jaar uitgegeven?',
  'What was my biggest payment this month?': 'Wat was mijn grootste betaling deze maand?',
  'When is my salary due?': 'Wanneer krijg ik mijn salaris?',

  // The days an answer is about
  today: 'vandaag',
  yesterday: 'gisteren',
  'this week': 'deze week',
  'last week': 'vorige week',
  'this month': 'deze maand',
  'last month': 'vorige maand',
  'this year': 'dit jaar',
  'last year': 'vorig jaar',
  'in the last {n} day': 'in de afgelopen {n} dag',
  'in the last {n} days': 'in de afgelopen {n} dagen',
  'in the last {n} week': 'in de afgelopen {n} week',
  'in the last {n} weeks': 'in de afgelopen {n} weken',
  'in the last {n} month': 'in de afgelopen {n} maand',
  'in the last {n} months': 'in de afgelopen {n} maanden',
  'in {year}': 'in {year}',
  'in {month}': 'in {month}',
  'the same days the year before': 'dezelfde dagen een jaar eerder',
  'the month before': 'de maand ervoor',
  'the day before': 'de dag ervoor',
  'the week before': 'de week ervoor',
  'the {n} days before': 'de {n} dagen ervoor',

  // The answers
  'You spent nothing on {category} {when}.': 'Je hebt {when} niets uitgegeven aan {category}.',
  'You spent nothing at “{about}” {when}: I found no payments with those words.':
    'Je hebt {when} niets uitgegeven bij “{about}”: ik vond geen betalingen met die woorden.',
  'You spent nothing {when}.': 'Je hebt {when} niets uitgegeven.',
  'Search all your transactions': 'Zoek in al je transacties',
  Payments: 'Betalingen',
  'On average': 'Gemiddeld',
  'About the same as {earlier}.': 'Ongeveer evenveel als {earlier}.',
  'That is {amount} more than {earlier}.': 'Dat is {amount} meer dan {earlier}.',
  'That is {amount} less than {earlier}.': 'Dat is {amount} minder dan {earlier}.',
  'You spent {amount} on {category} {when}, in {n} payment.':
    'Je hebt {when} {amount} uitgegeven aan {category}, in {n} betaling.',
  'You spent {amount} on {category} {when}, in {n} payments.':
    'Je hebt {when} {amount} uitgegeven aan {category}, in {n} betalingen.',
  'You spent {amount} at “{about}” {when}, in {n} payment.':
    'Je hebt {when} {amount} uitgegeven bij “{about}”, in {n} betaling.',
  'You spent {amount} at “{about}” {when}, in {n} payments.':
    'Je hebt {when} {amount} uitgegeven bij “{about}”, in {n} betalingen.',
  'You spent {amount} {when}, in {n} payment.': 'Je hebt {when} {amount} uitgegeven, in {n} betaling.',
  'You spent {amount} {when}, in {n} payments.': 'Je hebt {when} {amount} uitgegeven, in {n} betalingen.',
  'See these payments': 'Bekijk deze betalingen',
  'Nothing came in {when}.': 'Er kwam {when} niets binnen.',
  '{amount} came in {when}, most of it from {name}.': 'Er kwam {when} {amount} binnen, het meeste van {name}.',
  '{amount} came in {when}, from {name}.': 'Er kwam {when} {amount} binnen, van {name}.',
  'See what came in': 'Bekijk wat er binnenkwam',
  'You paid nothing {when}.': 'Je hebt {when} niets betaald.',
  'Your largest payment {when} was {amount} to {name}, on {day}.':
    'Je grootste betaling {when} was {amount} aan {name}, op {day}.',
  'Then: {name}': 'Daarna: {name}',
  'Open the payment': 'Open de betaling',
  'I cannot say yet: free to spend is worked out once your accounts have transactions.':
    'Dat kan ik nog niet zeggen: vrij te besteden wordt berekend zodra er transacties op je rekeningen staan.',
  'You can still spend {amount} until {day}: about {perDay} a day for {n} day.':
    'Je kunt tot {day} nog {amount} uitgeven: ongeveer {perDay} per dag, {n} dag lang.',
  'You can still spend {amount} until {day}: about {perDay} a day for {n} days.':
    'Je kunt tot {day} nog {amount} uitgeven: ongeveer {perDay} per dag, {n} dagen lang.',
  'There is nothing free to spend until {day}: you are {amount} short of what is already spoken for.':
    'Tot {day} is er niets vrij te besteden: je komt {amount} tekort voor wat al een bestemming heeft.',
  'On your accounts': 'Op je rekeningen',
  'Income still expected': 'Inkomen dat nog komt',
  'Payments still to come': 'Betalingen die nog komen',
  'Kept as buffer': 'Apart als buffer',
  'See how it adds up': 'Bekijk hoe het is opgebouwd',
  'Yes, {amount} fits today: your balance would be lowest on {day}, at {low}, above your buffer of {buffer}.':
    'Ja, {amount} past vandaag: je saldo is dan op zijn laagst op {day}, met {low}, boven je buffer van {buffer}.',
  'It is tight. With {amount} today, your balance would be lowest on {day}, at {low}, into your buffer of {buffer}.':
    'Het is krap. Met {amount} vandaag is je saldo op zijn laagst op {day}, met {low}: dan zit je in je buffer van {buffer}.',
  'Not without running short: with {amount} today, your balance would be lowest on {day}, at {low}.':
    'Niet zonder tekort te komen: met {amount} vandaag is je saldo op zijn laagst op {day}, met {low}.',
  'Up to {room} would fit.': 'Tot {room} past wel.',
  'Free to spend now': 'Nu vrij te besteden',
  'The most that fits today': 'Het meeste dat vandaag past',
  'Looked ahead until': 'Vooruitgekeken tot',
  'Try another day or amount': 'Probeer een andere dag of een ander bedrag',
  'You have no savings account in the app.': 'Je hebt geen spaarrekening in de app.',
  'You have no accounts in the app yet.': 'Je hebt nog geen rekeningen in de app.',
  'There is {amount} on {account}.': 'Er staat {amount} op {account}.',
  'You have {amount} in savings, on {n} accounts.': 'Je hebt {amount} aan spaargeld, op {n} rekeningen.',
  'You have {amount} in all, on {n} accounts.': 'Je hebt in totaal {amount}, op {n} rekeningen.',
  'See what you own and owe': 'Bekijk wat je hebt en wat je schuldig bent',
  'I see nothing expected for “{about}” in the coming three months.':
    'Ik zie de komende drie maanden niets verwacht voor “{about}”.',
  'I see nothing expected to come in in the coming three months.':
    'Ik zie de komende drie maanden niets dat nog binnenkomt.',
  'I see nothing expected to pay in the coming three months.':
    'Ik zie de komende drie maanden niets dat je nog moet betalen.',
  'See your outlook': 'Bekijk je vooruitblik',
  '{name} is expected today: about {amount}.': '{name} wordt vandaag verwacht: ongeveer {amount}.',
  '{name} is expected tomorrow: about {amount}.': '{name} wordt morgen verwacht: ongeveer {amount}.',
  '{name} is expected on {day}, in {days} days: about {amount}.':
    '{name} wordt verwacht op {day}, over {days} dagen: ongeveer {amount}.',
  '{name} is due today: about {amount}.': '{name} wordt vandaag afgeschreven: ongeveer {amount}.',
  '{name} is due tomorrow: about {amount}.': '{name} wordt morgen afgeschreven: ongeveer {amount}.',
  '{name} is due on {day}, in {days} days: about {amount}.':
    '{name} wordt afgeschreven op {day}, over {days} dagen: ongeveer {amount}.',
  'See everything that is coming': 'Bekijk alles wat eraan komt',
  'The app has not recognised any fixed costs yet.': 'De app heeft nog geen vaste lasten herkend.',
  'See Recurring': 'Bekijk Terugkerend',
  'Your fixed costs come to about {amount} a month, over {n} recurring payment. The largest is {name}.':
    'Je vaste lasten zijn ongeveer {amount} per maand, verdeeld over {n} terugkerende betaling. De grootste is {name}.',
  'Your fixed costs come to about {amount} a month, over {n} recurring payments. The largest is {name}.':
    'Je vaste lasten zijn ongeveer {amount} per maand, verdeeld over {n} terugkerende betalingen. De grootste is {name}.',
  '{amount} a month': '{amount} per maand',
  'See them all': 'Bekijk ze allemaal',
  'You have no goals yet. Add one under Goals and the app helps you save for it.':
    'Je hebt nog geen doelen. Voeg er een toe onder Doelen en de app helpt je ervoor te sparen.',
  'Add a goal': 'Voeg een doel toe',
  'You saved {amount} towards your goal {name}.': 'Je hebt {amount} gespaard voor je doel {name}.',
  'You saved {amount} towards your {n} goals.': 'Je hebt {amount} gespaard voor je {n} doelen.',
  '{balance} of {target} ({pct}%)': '{balance} van {target} ({pct}%)',
  'See your goals': 'Bekijk je doelen',
  'I do not know that one, and found no transactions with “{about}”.':
    'Dat weet ik niet, en ik vond geen transacties met “{about}”.',
  'I found {n} transaction with “{about}” {when}': 'Ik vond {when} {n} transactie met “{about}”',
  'I found {n} transactions with “{about}” {when}': 'Ik vond {when} {n} transacties met “{about}”',
  'I found {n} transaction with “{about}”': 'Ik vond {n} transactie met “{about}”',
  'I found {n} transactions with “{about}”': 'Ik vond {n} transacties met “{about}”',
  '{found}: {paid} paid and {received} received.': '{found}: {paid} betaald en {received} ontvangen.',
  '{found}: {paid} paid.': '{found}: {paid} betaald.',
  '{found}: {received} received.': '{found}: {received} ontvangen.',
  'The last one was on {day}.': 'De laatste was op {day}.',
  'See them': 'Bekijk ze',
  'I did not understand that. Try one of these, or type a shop or a word to search your transactions.':
    'Dat begreep ik niet. Probeer een van deze vragen, of typ een winkel of een woord om in je transacties te zoeken.',

  // ── The glossary (glossary.ts) ──
  'Free to spend': 'Vrij te besteden',
  'Free to spend is what you can spend until your next income without touching anything that is already spoken for. It starts from your balance, adds the income still expected, and takes off the payments still to come, what you set aside for goals and yearly bills, and your safety buffer.':
    'Vrij te besteden is wat je tot je volgende inkomen kunt uitgeven zonder aan geld te komen dat al een bestemming heeft. Het begint bij je saldo, telt het inkomen op dat nog komt, en haalt eraf: de betalingen die nog komen, wat je opzijzet voor doelen en jaarlijkse rekeningen, en je buffer.',
  'See how yours adds up': 'Bekijk hoe het bij jou is opgebouwd',
  'A direct debit': 'Een automatische incasso',
  'A direct debit is a payment a company takes from your account itself, because you gave it permission once: rent, energy, a subscription. You do not have to do anything, but the money has to be there on the day. If one was taken wrongly, your bank can pay it back within eight weeks.':
    'Een automatische incasso is een betaling die een bedrijf zelf van je rekening afschrijft, omdat je daar één keer toestemming voor gaf: huur, energie, een abonnement. Je hoeft niets te doen, maar het geld moet er die dag wel staan. Is er iets onterecht afgeschreven, dan kan je bank het binnen acht weken terugboeken.',
  'See your recurring payments': 'Bekijk je terugkerende betalingen',
  'A buffer': 'Een buffer',
  'A buffer is money you keep aside for what you cannot plan: a broken phone, a bill that is higher than expected, a month with less income. The app keeps your safety buffer out of free to spend, so you do not spend it by accident. A common aim is to work towards three months of fixed costs.':
    'Een buffer is geld dat je apart houdt voor wat je niet kunt plannen: een kapotte telefoon, een rekening die hoger uitvalt, een maand met minder inkomen. De app houdt je buffer buiten vrij te besteden, zodat je hem niet per ongeluk uitgeeft. Een veelgebruikt streven is toewerken naar drie maanden vaste lasten.',
  'Set your buffer': 'Stel je buffer in',
  'The financial month': 'De financiële maand',
  'Your financial month runs from one income to the next, for example from the 24th to the 23rd, instead of from the 1st. Budgets and free to spend follow it, because that is how your money really comes and goes. The app finds the day from your income; you can also set it yourself.':
    'Je financiële maand loopt van het ene inkomen tot het volgende, bijvoorbeeld van de 24e tot de 23e, in plaats van vanaf de 1e. Budgetten en vrij te besteden volgen die maand, omdat je geld zo echt binnenkomt en weggaat. De app leidt de dag af uit je inkomen; je kunt hem ook zelf instellen.',
  'See or change it': 'Bekijk of wijzig het',
  'Fixed costs': 'Vaste lasten',
  'Fixed costs are the payments that come back by themselves: rent, energy, insurance, phone, subscriptions. The app recognises them from your transactions as recurring patterns and counts them in before they are paid, so free to spend already knows about them.':
    'Vaste lasten zijn de betalingen die vanzelf terugkomen: huur, energie, verzekeringen, telefoon, abonnementen. De app herkent ze in je transacties als terugkerende patronen en telt ze mee voordat ze betaald zijn, zodat vrij te besteden er al rekening mee houdt.',
  'See yours': 'Bekijk die van jou',
  'Interest on a debt': 'Rente op een schuld',
  'Interest is what borrowing costs: a percentage a year of what you still owe. Of each monthly payment a part is interest and the rest pays off the debt, so the longer a debt runs, the more it costs in all. Paying off extra on the debt with the highest rate saves the most.':
    'Rente is wat lenen kost: een percentage per jaar van wat je nog schuldig bent. Van elke maandbetaling is een deel rente en lost de rest de schuld af; hoe langer een schuld loopt, hoe meer hij in totaal kost. Extra aflossen op de schuld met het hoogste rentepercentage bespaart het meest.',
  'See your loans': 'Bekijk je leningen',
  'Setting aside for yearly bills': 'Opzijzetten voor jaarlijkse rekeningen',
  'Bills that come once a year or a quarter, such as insurance or a tax, can be spread over the months: you put a fixed amount aside each month, and the money is there when the bill comes. The app keeps that amount out of free to spend.':
    'Rekeningen die één keer per jaar of per kwartaal komen, zoals een verzekering of een belasting, kun je over de maanden spreiden: je zet elke maand een vast bedrag opzij, en het geld is er als de rekening komt. De app houdt dat bedrag buiten vrij te besteden.',
  'Switch it on under Goals': 'Zet het aan onder Doelen',
  'An overdraft': 'Rood staan',
  'An overdraft is a balance below zero: you spend money of the bank. It is a loan with a high interest rate, charged for each day you are below zero. The outlook warns you ahead when a payment will not fit, so you can move money in time.':
    'Rood staan is een saldo onder nul: je geeft geld van de bank uit. Het is een lening met een hoge rente, die je betaalt voor elke dag dat je onder nul staat. De vooruitblik waarschuwt je vooraf als een betaling niet past, zodat je op tijd geld kunt overboeken.',

  // ── Free to spend, opened up (routes/explain.ts) ──
  'Until your next main income arrives.': 'Tot je volgende hoofdinkomen binnenkomt.',
  'Until the end of the calendar month.': 'Tot het einde van de kalendermaand.',
  'Until the end of your financial month.': 'Tot het einde van je financiële maand.',
  'Free to spend has not been calculated yet': 'Vrij te besteden is nog niet berekend',

  // ── The review (review.ts) ──
  'In {period} you kept {kept} of the {income} that came in: {pct}%.':
    'In {period} hield je {kept} over van de {income} die binnenkwam: {pct}%.',
  'I kept {pct}% of what came in': 'Ik hield {pct}% over van wat binnenkwam',
  'In {period} {amount} more went out than came in.': 'In {period} ging er {amount} meer uit dan er binnenkwam.',
  'You spent {amount}, {pct}% more than in {previous}.': 'Je gaf {amount} uit, {pct}% meer dan in {previous}.',
  'You spent {amount}, {pct}% less than in {previous}.': 'Je gaf {amount} uit, {pct}% minder dan in {previous}.',
  'Spent {pct}% less than in {previous}': '{pct}% minder uitgegeven dan in {previous}',
  'You spent {amount}.': 'Je gaf {amount} uit.',
  'Most went to {category}: {amount}, {pct}% of your spending.':
    'Het meeste ging naar {category}: {amount}, {pct}% van je uitgaven.',
  'Most went to {icon} {category}: {pct}%': 'Het meeste ging naar {icon} {category}: {pct}%',
  'You paid {name} {count} times, {amount} together.': 'Je betaalde {count} keer aan {name}, samen {amount}.',
  'On {n} day you spent nothing apart from fixed costs.': 'Op {n} dag gaf je niets uit behalve vaste lasten.',
  'On {n} days you spent nothing apart from fixed costs.': 'Op {n} dagen gaf je niets uit behalve vaste lasten.',
  '{n} day without spending': '{n} dag zonder uitgaven',
  '{n} days without spending': '{n} dagen zonder uitgaven',
  'Your most expensive day was {day}: {amount}.': 'Je duurste dag was {day}: {amount}.',
  'Your largest payment: {amount} to {name}.': 'Je grootste betaling: {amount} aan {name}.',
  '{high} was your most expensive month ({highAmount}), {low} the lightest ({lowAmount}).':
    'Je duurste maand was {high} ({highAmount}), je goedkoopste {low} ({lowAmount}).',
  'Most expensive month: {month}': 'Duurste maand: {month}',
  'Your trip {name} cost {amount}.': 'Je reis {name} kostte {amount}.',
  '{pct}% of your spending was fixed costs.': '{pct}% van je uitgaven was vaste lasten.',

  // ── Measures: the widgets on Home, Insights, Outlook and Goals (measures.ts) ──
  'Balance dips below your buffer': 'Saldo zakt onder je buffer',
  'Your balance is heading below your buffer 📉': 'Je saldo zakt straks onder je buffer 📉',
  'In the next 30 days it comes {{value}} short of the buffer you want to keep. Moving a payment or spending a little less now prevents it.':
    'In de komende 30 dagen kom je {{value}} tekort op de buffer die je wilt aanhouden. Een betaling verzetten of nu iets minder uitgeven voorkomt dat.',
  'Spending faster than normal': 'Sneller uitgeven dan normaal',
  'This month is running expensive 🏃': 'Deze maand wordt duur 🏃',
  'At this pace you end the month {{value}} above what is normal for you. Slowing down now is easier than catching up later.':
    'In dit tempo eindig je de maand {{value}} boven wat voor jou normaal is. Nu afremmen is makkelijker dan later inhalen.',
  'Savings rate is low': 'Spaarquote is laag',
  'Your savings rate is {{value}} 🪙': 'Je spaarquote is {{value}} 🪙',
  'That is the share of your income you kept over the last three months, below the {{threshold}}% you aim for. One fixed cost less or a monthly amount to a goal moves it most.':
    'Dat is het deel van je inkomen dat je de afgelopen drie maanden overhield, onder de {{threshold}}% waar je naar streeft. Eén vaste last minder of een maandbedrag naar een doel helpt het meest.',
  'Goals ask more than is left over': 'Doelen vragen meer dan er overblijft',
  'Your goals need {{value}} more a month 🎯': 'Je doelen hebben {{value}} per maand meer nodig 🎯',
  'That is on top of what you had left over lately. Move a target date, lower a target, or free up money each month.':
    'Dat komt boven op wat je de laatste tijd overhield. Verzet een einddatum, verlaag een doelbedrag, of maak elke maand geld vrij.',
  'Money left over before payday': 'Geld over vóór je betaaldag',
  '{{value}} is left over before payday 💸': 'Je houdt {{value}} over tot je betaaldag 💸',
  'Until your next income your balance stays that far above your buffer. Moved to savings now, it does not disappear into next month.':
    'Tot je volgende inkomen blijft je saldo zo ver boven je buffer. Zet je het nu op je spaarrekening, dan verdwijnt het niet in de volgende maand.',
  'Round-ups to set aside': 'Afrondingen om opzij te zetten',
  'Your round-ups last month: {{value}} 🪙': 'Je afrondingen van vorige maand: {{value}} 🪙',
  'That is every everyday payment rounded up to the next euro. Small enough not to miss, and it adds up over a year.':
    'Dat is elke dagelijkse betaling afgerond naar de volgende hele euro. Klein genoeg om niet te missen, en over een jaar telt het op.',
  'Balance heads below zero': 'Saldo zakt onder nul',
  'You are heading {{value}} below zero ⚠️': 'Je komt straks {{value}} onder nul ⚠️',
  'That is where your balance goes in the next 30 days if nothing changes. These are the ways to prevent it, the cheapest first.':
    'Daar gaat je saldo in de komende 30 dagen naartoe als er niets verandert. Zo kun je het voorkomen, de goedkoopste manier eerst.',
  'A budget is going fast': 'Een budget gaat hard',
  'A budget is going faster than the month 🧺': 'Een budget gaat sneller op dan de maand 🧺',
  'At this pace it is used up before your next income. The amount per week shows what keeps it within the budget.':
    'In dit tempo is het op vóór je volgende inkomen. Het bedrag per week laat zien waarmee je binnen het budget blijft.',
  'Left over before payday to savings': 'Over vóór betaaldag naar spaarrekening',
  'Round-ups to savings': 'Afrondingen naar spaarrekening',
  'Part of extra money to savings': 'Deel van extra geld naar spaarrekening',
  'your savings': 'je spaargeld',
  'Extra repayment {name}': 'Extra aflossing {name}',
  'This measure has nothing to move': 'Bij deze maatregel valt niets over te boeken',
  'There is no debt to repay extra on now': 'Er is nu geen schuld om extra op af te lossen',
  'You could start investing 📈': 'Je zou kunnen beginnen met beleggen 📈',
  'Your savings are {{savings}}. Keeping {{buffer}} for setbacks (three months of spending) and {{goals}} for your goals, {{room}} is left that you may not need for years. Money like that can grow in an index fund. It is your choice: the app only does the sums.':
    'Je hebt {{savings}} aan spaargeld. Houd je {{buffer}} achter de hand voor tegenvallers (drie maanden uitgaven) en {{goals}} voor je doelen, dan blijft er {{room}} over dat je misschien jaren niet nodig hebt. Zulk geld kan groeien in een indexfonds. De keuze is aan jou: de app rekent het alleen voor.',
  'Room to invest': 'Ruimte om te beleggen',

  // ── Preferences (preferences.ts) ──
  'Safety buffer': 'Buffer',
  'The amount you always want to keep. It is left out of free to spend, and you are warned when your balance is heading below it.':
    'Het bedrag dat je altijd wilt aanhouden. Het telt niet mee in vrij te besteden, en je krijgt een waarschuwing als je saldo eronder dreigt te zakken.',
  'Smooth yearly bills': 'Jaarlijkse rekeningen spreiden',
  'Set a part of your quarterly to yearly bills aside each month, inside free to spend.':
    'Zet elke maand een deel van je kwartaal- tot jaarrekeningen opzij, binnen vrij te besteden.',
  Saving: 'Sparen',
  'Savings rate you aim for': 'Spaarquote waar je naar streeft',
  'The share of your income you want to keep. Calculations and nudges can compare your real savings rate with it.':
    'Het deel van je inkomen dat je wilt overhouden. Berekeningen en seintjes kunnen je echte spaarquote ermee vergelijken.',
  'Share of extra money to set aside': 'Deel van extra geld om opzij te zetten',
  'When clearly more than usual comes in, such as a bonus or a tax refund, the app offers to move this share to savings.':
    'Komt er duidelijk meer binnen dan normaal, zoals een bonus of een belastingteruggave, dan stelt de app voor dit deel naar je spaarrekening over te boeken.',
  'Interest your savings earn': 'Rente op je spaargeld',
  'The yearly rate on your savings account, from your bank. Extra repayment offers compare a debt with it. Left empty, the app works it out from the interest your bank paid, or assumes 1.5%.':
    'Het rentepercentage per jaar op je spaarrekening, van je bank. Voorstellen om extra af te lossen vergelijken een schuld hiermee. Laat je het leeg, dan leidt de app het af uit de rente die je bank uitkeerde, of gaat uit van 1,5%.',
  'Offer extra repayments on debts': 'Extra aflossen op schulden voorstellen',
  'When extra money comes in or is left over before payday, also offer to repay it on the debt that costs the most interest, when that costs clearly more than savings earn.':
    'Komt er extra geld binnen of houd je geld over vóór je betaaldag, stel dan ook voor het af te lossen op de schuld die de meeste rente kost, als die duidelijk meer kost dan sparen oplevert.',
  'Your financial month': 'Je financiële maand',
  'When your month starts': 'Wanneer je maand begint',
  'The day my income arrives': 'De dag dat mijn inkomen binnenkomt',
  'A fixed day of the month': 'Een vaste dag van de maand',
  'The 1st (calendar month)': 'De 1e (kalendermaand)',
  'Your financial month runs from money in to the next money in. Insights and free to spend follow it. By income needs one clear monthly income; otherwise the fixed day below is used.':
    'Je financiële maand loopt van geld binnen tot het volgende geld binnen. Inzicht en vrij te besteden volgen die maand. Op inkomen kan alleen met één duidelijk maandelijks inkomen; anders geldt de vaste dag hieronder.',
  'Day of the month': 'Dag van de maand',
  'The day your financial month starts when you choose a fixed day, or when it cannot follow your income.':
    'De dag waarop je financiële maand begint als je een vaste dag kiest, of als hij je inkomen niet kan volgen.',
  'Follow banking days': 'Bankwerkdagen volgen',
  'When the day falls in a weekend or on a bank holiday, start on the last banking day before it. A salary that is paid early then still counts for the month it is meant for.':
    'Valt de dag in een weekend of op een feestdag, begin dan op de laatste bankwerkdag ervoor. Een salaris dat eerder wordt betaald, telt zo toch mee voor de maand waarvoor het bedoeld is.',
  Predictions: 'Voorspellingen',
  'Days to wait for an expected payment': 'Dagen wachten op een verwachte betaling',
  'How many days after the expected date a payment still counts as coming, before it is reported as missed.':
    'Hoeveel dagen na de verwachte datum een betaling nog als onderweg telt, voordat hij als gemist wordt gemeld.',
  on: 'aan',
  off: 'uit',
  you: 'jij',
  '{label}: choose on or off': '{label}: kies aan of uit',
  '{label}: choose one of the options': '{label}: kies een van de opties',
  '{label}: a percentage with at most two decimals, for example 2.25, or empty':
    '{label}: een percentage met hooguit twee decimalen, bijvoorbeeld 2,25, of leeg',
  '{label}: between {min}% and {max}%': '{label}: tussen {min}% en {max}%',
  '{label}: fill in a whole amount in cents': '{label}: vul een heel bedrag in centen in',
  '{label}: fill in a whole number': '{label}: vul een heel getal in',
  '{label}: between {min} and {max}': '{label}: tussen {min} en {max}',
  'Unknown preference: {key}': 'Onbekende voorkeur: {key}',

  // ── A payment divided over categories (parts.ts) ──
  'A payment can be divided in at most {max} parts': 'Je kunt een betaling in hooguit {max} delen verdelen',
  'Choose a category for every part': 'Kies voor elk deel een categorie',
  'A part of a payment is spending: choose a spending category':
    'Een deel van een betaling is een uitgave: kies een uitgavencategorie',
  'What you give no part stays in the category of the payment itself: leave that one out':
    'Wat je geen deel geeft, blijft in de categorie van de betaling zelf: laat die weg',
  'Each category once: add the amounts together': 'Elke categorie één keer: tel de bedragen bij elkaar op',
  'Fill in an amount for every part': 'Vul voor elk deel een bedrag in',
  'The parts are together more than the payment': 'De delen zijn samen meer dan de betaling',

  // ── What you own and owe (networth.ts) ──
  Crypto: 'Crypto',
  'Investments elsewhere': 'Beleggingen elders',
  'Savings elsewhere': 'Spaargeld elders',
  'A car or other vehicle': 'Een auto of ander voertuig',
  'Something else you own': 'Iets anders dat van jou is',
  'Study debt': 'Studieschuld',
  'Pay later': 'Achteraf betalen',
  'Credit card': 'Creditcard',
  'Borrowed from family or friends': 'Geleend van familie of vrienden',
  'Something else you owe': 'Iets anders dat je schuldig bent',
  'Give it a name': 'Geef het een naam',
  'Choose what kind of thing it is': 'Kies wat voor iets het is',
  'What is on the card': 'Wat er op de kaart staat',
  'In the red': 'Rood staan',
  "At today's prices": 'Tegen de koersen van vandaag',
  'Your own figure': 'Je eigen bedrag',
  'What you put in': 'Wat je hebt ingelegd',
  Appraised: 'Getaxeerd',
  'The WOZ value': 'De WOZ-waarde',
  'Your own estimate': 'Je eigen schatting',
  'Built up to repay the mortgage': 'Opgebouwd om de hypotheek af te lossen',

  // ── The picture (picture.ts) ──
  'There is less than two months of history: trends appear once more months are in.':
    'Er is minder dan twee maanden aan gegevens: trends verschijnen zodra er meer maanden zijn.',
  'the last {n} months': 'de afgelopen {n} maanden',
  'the same months a year earlier': 'dezelfde maanden een jaar eerder',
  'the {n} months before': 'de {n} maanden ervoor',
  'A year ago': 'Een jaar geleden',
  'At the end of {month}': 'Eind {month}',
  'Together your accounts and investments hold {amount} today.':
    'Samen staat er vandaag {amount} op je rekeningen en in je beleggingen.',
  'Together your accounts hold {amount} today.': 'Samen staat er vandaag {amount} op je rekeningen.',
  '{since} that was {amount}: {difference} more now.': '{since} was dat {amount}: nu {difference} meer.',
  '{since} that was {amount}: {difference} less now.': '{since} was dat {amount}: nu {difference} minder.',
  '{name} was worth {value} on {day}, by your own figure.':
    '{name} was op {day} {value} waard, volgens je eigen bedrag.',
  'You have put {amount} into investments, after what came back; {since} that was {before}.':
    'Je hebt {amount} ingelegd in beleggingen, na aftrek van wat terugkwam; {since} was dat {before}.',
  'What you have counts it at what you put in, because the bank does not show its value.':
    'In wat je hebt telt het mee voor wat je hebt ingelegd, omdat de bank de waarde niet laat zien.',
  'Savings went from {from} to {to} in that time; about {amount} a month went into savings over {span}.':
    'Je spaargeld ging in die tijd van {from} naar {to}; over {span} ging er ongeveer {amount} per maand naar je spaargeld.',
  'Savings went from {from} to {to} in that time; about {amount} a month came out of savings over {span}.':
    'Je spaargeld ging in die tijd van {from} naar {to}; over {span} ging er ongeveer {amount} per maand van je spaargeld af.',
  'Income has been steady: about {amount} a month came in over {span}, as in {prior}.':
    'Je inkomen is stabiel: over {span} kwam er ongeveer {amount} per maand binnen, net als in {prior}.',
  'Spending has been steady: about {amount} a month went out over {span}, as in {prior}.':
    'Je uitgaven zijn stabiel: over {span} ging er ongeveer {amount} per maand uit, net als in {prior}.',
  'About {amount} a month came in over {span}, against {before} in {prior}.':
    'Over {span} kwam er ongeveer {amount} per maand binnen, tegen {before} in {prior}.',
  'About {amount} a month went out over {span}, against {before} in {prior}.':
    'Over {span} ging er ongeveer {amount} per maand uit, tegen {before} in {prior}.',
  'About {amount} a month came in over {span}, against {before} in {prior} ({pct}).':
    'Over {span} kwam er ongeveer {amount} per maand binnen, tegen {before} in {prior} ({pct}).',
  'About {amount} a month went out over {span}, against {before} in {prior} ({pct}).':
    'Over {span} ging er ongeveer {amount} per maand uit, tegen {before} in {prior} ({pct}).',
  'Over the last {months} months {pct}% of what came in was not spent: {amount} a month on average. In {more} of those {months} months more came in than went out.':
    'In de afgelopen {months} maanden is {pct}% van wat binnenkwam niet uitgegeven: gemiddeld {amount} per maand. In {more} van die {months} maanden kwam er meer binnen dan er uitging.',
  'Payments that return, such as rent, insurance and subscriptions, were about {amount} a month: {pct}% of what went out.':
    'Betalingen die terugkomen, zoals huur, verzekeringen en abonnementen, waren ongeveer {amount} per maand: {pct}% van wat eruit ging.',
  '{name} first appears in {month} and is now about {now} a month.':
    '{name} komt voor het eerst voor in {month} en is nu ongeveer {now} per maand.',
  '{name} was about {was} a month in {prior} and has all but stopped.':
    '{name} was ongeveer {was} per maand in {prior} en is bijna gestopt.',
  '{name} is {difference} a month more than in {prior}: {now} against {was}.':
    '{name} is {difference} per maand meer dan in {prior}: {now} tegen {was}.',
  '{name} is {difference} a month less than in {prior}: {now} against {was}.':
    '{name} is {difference} per maand minder dan in {prior}: {now} tegen {was}.',
  'The months in which most went out were {first} ({firstAmount}) and {second} ({secondAmount}); a usual month is around {usual}.':
    'De maanden waarin het meeste uitging waren {first} ({firstAmount}) en {second} ({secondAmount}); een gewone maand is rond {usual}.',
  'The month in which most went out was {first} ({firstAmount}); a usual month is around {usual}.':
    'De maand waarin het meeste uitging was {first} ({firstAmount}); een gewone maand is rond {usual}.',
  'Your goal adds up to {target}, of which {balance} is there ({pct}%). Reaching it by its date takes {needed} a month from here; over {span} about {saved} a month went into savings.':
    'Je doel is samen {target}, waarvan er {balance} is ({pct}%). Om het op tijd te halen is vanaf nu {needed} per maand nodig; over {span} ging er ongeveer {saved} per maand naar je spaargeld.',
  'Your {n} goals add up to {target}, of which {balance} is there ({pct}%). Reaching them by their dates takes {needed} a month from here; over {span} about {saved} a month went into savings.':
    'Je {n} doelen zijn samen {target}, waarvan er {balance} is ({pct}%). Om ze op tijd te halen is vanaf nu {needed} per maand nodig; over {span} ging er ongeveer {saved} per maand naar je spaargeld.',

  // ── Trips (trips.ts) ──
  'Give the trip a name of at most 30 letters, digits, spaces or dashes':
    'Geef de reis een naam van maximaal 30 letters, cijfers, spaties of streepjes',
  'The last day is before the first day': 'De laatste dag ligt voor de eerste dag',
  'A trip is at most {days} days': 'Een reis duurt hooguit {days} dagen',
  'You already have a trip with this name': 'Je hebt al een reis met deze naam',

  // ── The financial month and the income pattern (finmonth.ts) ──
  'every week': 'elke week',
  'every four weeks': 'elke vier weken',
  'every month': 'elke maand',
  'every quarter': 'elk kwartaal',
  'twice a year': 'twee keer per jaar',
  'once a year': 'één keer per jaar',
  'no regular income was found': 'er is geen regelmatig inkomen gevonden',
  'there are several incomes of similar size ({first} and {second}), so there is no single day your month starts':
    'er zijn meerdere inkomens van vergelijkbare grootte ({first} en {second}), dus er is niet één dag waarop je maand begint',
  '{name} arrives {howOften}, so its day moves through the month':
    '{name} komt {howOften} binnen, dus de dag schuift door de maand',
  '{name} arrives every month, around the {day}': '{name} komt elke maand binnen, rond de {day}',
  '{name} arrives every month': '{name} komt elke maand binnen',
  'Income pattern changed': 'Inkomenspatroon veranderd',
  'Your income pattern changed 🗓️': 'Je inkomenspatroon is veranderd 🗓️',
  'Your financial month can now follow your income: it then starts the day your income arrives.':
    'Je financiële maand kan nu je inkomen volgen: hij begint dan op de dag dat je inkomen binnenkomt.',
  'Your financial month follows your income again.': 'Je financiële maand volgt je inkomen weer.',
  'Your financial month can no longer follow your income. Until you choose, it starts on the {day}; pick the day that suits you under Preferences.':
    'Je financiële maand kan je inkomen niet meer volgen. Tot je kiest, begint hij op de {day}; kies onder Voorkeuren de dag die bij je past.',
  'Your financial month does not depend on it, so nothing changes.':
    'Je financiële maand hangt er niet van af, dus er verandert niets.',
  'Income pattern': 'Inkomenspatroon',
  'Before: {before}. Now: {now}.': 'Eerst: {before}. Nu: {now}.',
  'Your financial month cannot follow your income now: {why}. It starts on the {day} instead.':
    'Je financiële maand kan je inkomen nu niet volgen: {why}. Hij begint daarom op de {day}.',

  // ── Recurring patterns (patterns.ts, routes/transactions.ts) ──
  'What it is for must be text': 'Waar het voor is moet tekst zijn',
  'What it is for can be at most 60 characters': 'Waar het voor is mag hooguit 60 tekens zijn',
  'The last payment must be a date from today up to 40 years ahead, or empty':
    'De laatste betaling moet een datum zijn van vandaag tot 40 jaar vooruit, of leeg',
  'a week': 'per week',
  'a month': 'per maand',
  'a quarter': 'per kwartaal',
  'every half year': 'elk half jaar',
  'a year': 'per jaar',
  'Your last payment for {who} is today': 'Je laatste betaling voor {who} is vandaag',
  'Your last payment for {who} is tomorrow': 'Je laatste betaling voor {who} is morgen',
  'Your last payment for {who} is in {days} days': 'Je laatste betaling voor {who} is over {days} dagen',
  '{amount}, the last date of the payment order at your bank.':
    '{amount}, de laatste datum van de periodieke overboeking bij je bank.',
  'After that {amount} {per} stays with you; your outlook already counts with it.':
    'Daarna houd je {amount} {per} over; je vooruitblik houdt er al rekening mee.',
  '{who} comes for the last time today': '{who} komt vandaag voor het laatst',
  '{who} comes for the last time tomorrow': '{who} komt morgen voor het laatst',
  '{who} comes for the last time in {days} days': '{who} komt over {days} dagen voor het laatst',
  'After that it no longer comes in; your outlook already counts with it.':
    'Daarna komt het niet meer binnen; je vooruitblik houdt er al rekening mee.',
  'Unknown pattern': 'Onbekend patroon',
  'The last payment comes from your scheduled payment: change it under Pay, Scheduled':
    'De laatste betaling komt uit je geplande betaling: wijzig die onder Betalen, Gepland',
  'The last payment comes from the payment order at your bank: change it there':
    'De laatste betaling komt uit de periodieke overboeking bij je bank: wijzig die daar',

  // ── Budgets, insights, whether something fits (routes) ──
  'Unknown category': 'Onbekende categorie',
  'Choose a category of spending': 'Kies een uitgavencategorie',
  'Fill in an amount above zero': 'Vul een bedrag boven nul in',
  'Choose today or a later day': 'Kies vandaag of een latere dag',
  'The app predicts your balance about three months ahead: choose a day up to {day}':
    'De app voorspelt je saldo ongeveer drie maanden vooruit: kies een dag tot en met {day}',

  // ── Signing in (api.ts) ──
  'Too many attempts. Try again in 15 minutes.': 'Te veel pogingen. Probeer het over 15 minuten opnieuw.',
  'a Saturday': 'een zaterdag',
  'a Sunday': 'een zondag',
  'a bank holiday': 'een feestdag',
};
