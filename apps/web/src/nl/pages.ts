/** Home, Insights, Outlook, Transactions, Recurring and their parts (pages.tsx, parts.tsx, inline.tsx, term.tsx, details.tsx). */
export const pages: Record<string, string> = {
  // How often, why free to spend moved, where an expected item comes from
  Weekly: 'Wekelijks',
  'Every 4 weeks': 'Elke 4 weken',
  Monthly: 'Maandelijks',
  Quarterly: 'Per kwartaal',
  'Half-yearly': 'Halfjaarlijks',
  Yearly: 'Jaarlijks',
  'First calculation': 'Eerste berekening',
  'Transactions received': 'Transacties binnengekomen',
  'New recurring pattern detected': 'Nieuw terugkerend patroon gevonden',
  'Expected payment did not arrive': 'Verwachte betaling kwam niet binnen',
  'A day passed': 'Een dag voorbij',
  'You changed a setting': 'Je hebt een instelling gewijzigd',
  announced: 'aangekondigd',
  scheduled: 'gepland',
  planned: 'ingepland',
  'owed to you': 'nog te krijgen',
  'asked of you': 'van jou gevraagd',
  new: 'nieuw',

  // Expected items
  'Show how this is predicted': 'Bekijk hoe dit wordt voorspeld',
  'Scheduled by you: pause, change or cancel it under Pay':
    'Door jou gepland: pauzeren, wijzigen of annuleren doe je onder Betalen',
  'Your share of a split payment: remind or settle it under Pay → Owed to you':
    'Jouw deel van een gedeelde betaling: stuur een herinnering of rond het af onder Betalen → Nog te krijgen',
  'Someone asked you to pay this back: pay or settle it under Pay → Asked of you':
    'Iemand vroeg je dit terug te betalen: betaal het of rond het af onder Betalen → Van jou gevraagd',
  'scheduled by you': 'door jou gepland',
  'seen twice so far': 'tot nu toe twee keer gezien',
  'usually {min}–{max}': 'meestal {min}–{max}',
  'moved from {date} ({why})': 'verplaatst van {date} ({why})',
  "👀 Heads up: this didn't come in": '👀 Let op: dit is niet binnengekomen',
  '<b>{name}</b> of {amount} was expected on {date} and has not arrived. It no longer counts in your outlook. If you cancelled it, pause it under <a>Recurring</a>.':
    '<b>{name}</b> van {amount} werd verwacht op {date} en is niet binnengekomen. Het telt niet meer mee in je vooruitblik. Heb je het opgezegd? Pauzeer het dan onder <a>Terugkerend</a>.',

  // Home
  '{account} now counts in free to spend.': '{account} telt nu mee in vrij te besteden.',
  '{account} no longer counts in free to spend.': '{account} telt niet meer mee in vrij te besteden.',
  'In your account': 'Op je rekening',
  'Still coming in': 'Komt nog binnen',
  'Bills on the way': 'Betalingen onderweg',
  'Everyday spending ({perDay} × {days} days)': 'Dagelijkse uitgaven ({perDay} × {days} dagen)',
  'Set aside for goals': 'Opzijgezet voor doelen',
  'Set aside for yearly bills': 'Opzijgezet voor jaarlijkse rekeningen',
  'New for you': 'Nieuw voor jou',
  'All nudges ›': 'Alle seintjes ›',
  'Free to spend': 'Vrij te besteden',
  'Show how this is calculated': 'Bekijk hoe dit is berekend',
  "That's <b>{perDay} a day</b> for {days} days — payday is {date} 🎉":
    'Dat is <b>{perDay} per dag</b> voor {days} dagen — je betaaldag is {date} 🎉',
  "You're {amount} short until payday on {date}. Check what's coming up 👉":
    'Je komt {amount} tekort tot je betaaldag op {date}. Kijk wat er nog aankomt 👉',
  'How we got there': 'Zo komen we daaraan',
  'Ways to show how free to spend is made up': 'Manieren om te laten zien hoe vrij te besteden is opgebouwd',
  List: 'Lijst',
  'Safety buffer': 'Buffer',
  Steps: 'Stappen',
  'Per day': 'Per dag',
  'Open it up: the data behind every line ›': 'Klap het open: de gegevens achter elke regel ›',
  'Coming up': 'Komt eraan',
  'Nothing on the radar for the next 30 days ✌️': 'Niets op de radar voor de komende 30 dagen ✌️',
  'Full outlook · Can I afford this? ›': 'Hele vooruitblik · Kan ik dit betalen? ›',
  'Your spending': 'Je uitgaven',
  '{amount} so far this month · {before} by this day last month':
    '{amount} tot nu toe deze maand · {before} op deze dag in de vorige maand',
  Accounts: 'Rekeningen',
  'Switch an account on to count its balance in free to spend, or off to leave it out, for example for savings.':
    'Zet een rekening aan om het saldo mee te tellen in vrij te besteden, of uit om het erbuiten te laten, bijvoorbeeld bij spaargeld.',
  'Why your free-to-spend moved': 'Waarom je vrij te besteden veranderde',

  // Insights
  'This financial month': 'Deze financiële maand',
  'Last financial month': 'Vorige financiële maand',
  'Last 3 months': 'Afgelopen 3 maanden',
  'This year': 'Dit jaar',
  'This month': 'Deze maand',
  'Last month': 'Afgelopen maand',
  Spending: 'Uitgaven',
  Income: 'Inkomen',
  'Choose which accounts count; without a choice all of them do':
    'Kies welke rekeningen meetellen; kies je niets, dan tellen ze allemaal mee',
  'All accounts': 'Alle rekeningen',
  'Showing <b>{period}</b> only.': 'Je ziet alleen <b>{period}</b>.',
  '✕ Back to {period}': '✕ Terug naar {period}',
  'Where the money went': 'Waar het geld naartoe ging',
  'Where the money came from': 'Waar het geld vandaan kwam',
  'All categories': 'Alle categorieën',
  '{from} – {to} · previous period {amount}': '{from} – {to} · vorige periode {amount}',
  'Per financial month': 'Per financiële maand',
  'Per month': 'Per maand',
  'Click a month to see the categories, merchants and transactions of that month only; click it again to let go.':
    'Klik op een maand om alleen de categorieën, bedrijven en transacties van die maand te zien; klik er nog een keer op om hem los te laten.',
  'Click a month to see the categories, merchants and transactions of that month only.':
    'Klik op een maand om alleen de categorieën, bedrijven en transacties van die maand te zien.',
  'Top merchants in {period}': 'Grootste winkels en bedrijven in {period}',
  'Top merchants': 'Grootste winkels en bedrijven',
  'Other / unknown': 'Overig / onbekend',
  'Your tags': 'Je labels',
  'Transactions: {name}': 'Transacties: {name}',
  'Tip: click a category or tag to see the transactions behind it, and a merchant for its own page.':
    'Tip: klik op een categorie of label om de transacties erachter te zien, en op een bedrijf voor de eigen pagina.',

  // Outlook
  'Where your balance is heading': 'Waar je saldo naartoe gaat',
  'The trend appears once there is a month of history on your accounts.':
    'De trend verschijnt zodra er een maand aan geschiedenis op je rekeningen staat.',
  '{amount} a month': '{amount} per maand',
  'Your balance jumps on payday and slides until the next one. The thick line is the average over the {days} days up to each day, so the jump is gone and the direction is left.':
    'Je saldo springt omhoog op je betaaldag en zakt daarna tot de volgende. De dikke lijn is het gemiddelde over de {days} dagen tot en met elke dag: de sprong is weg en de richting blijft over.',
  'Average balance now': 'Gemiddeld saldo nu',
  'over the last {days} days': 'over de laatste {days} dagen',
  'Last {n} months': 'Afgelopen {n} maanden',
  'from {amount}': 'vanaf {amount}',
  'Expected ahead': 'Verwacht voor straks',
  'from what is predicted': 'op basis van wat is voorspeld',
  'The accounts you spend from; savings are in the Picture.':
    'De rekeningen waarvan je uitgeeft; je spaargeld staat in het Totaalbeeld.',
  'Hide the table': 'Tabel verbergen',
  'Show as a table': 'Als tabel tonen',
  Day: 'Dag',
  Balance: 'Saldo',
  'Average over a month': 'Gemiddelde over een maand',
  '{date} (expected)': '{date} (verwacht)',
  '{n} days': '{n} dagen',
  'Balance now': 'Saldo nu',
  'Expected income': 'Verwacht inkomen',
  'Expected payments': 'Verwachte betalingen',
  'Lowest point': 'Laagste punt',
  'on {date}': 'op {date}',
  'the amount you always want to keep': 'het bedrag dat je altijd wilt overhouden',
  'lowest point is {amount} below it': 'laagste punt ligt er {amount} onder',
  'lowest point stays {amount} above it': 'laagste punt blijft er {amount} boven',
  'Projected balance': 'Verwacht saldo',
  'Expected payments and incomes on their dates, plus your usual day-to-day spending of {amount} per day.':
    'Verwachte betalingen en inkomsten op hun datum, plus je gebruikelijke dagelijkse uitgaven van {amount} per dag.',
  'Your buffer {amount}': 'Je buffer {amount}',
  'Expected payments and incomes': 'Verwachte betalingen en inkomsten',
  'Nothing expected.': 'Niets verwacht.',
  'On your other accounts': 'Op je andere rekeningen',
  "What is expected on accounts that don't count in free to spend, such as the arriving side of a transfer to your savings. Not in the totals above.":
    'Wat er wordt verwacht op rekeningen die niet meetellen in vrij te besteden, zoals het bedrag dat binnenkomt bij een overboeking naar je spaarrekening. Niet in de totalen hierboven.',

  // Transactions
  'Search merchant or description': 'Zoek op bedrijf of omschrijving',
  'All tags': 'Alle labels',
  to: 'tot',
  '{n} transaction': '{n} transactie',
  '{n} transactions': '{n} transacties',
  'Clear filters ×': 'Filters wissen ×',
  What: 'Wat',
  'Open the details': 'Details openen',
  loan: 'lening',
  recurring: 'terugkerend',
  'split · yours {amount}': 'gedeeld · jouw deel {amount}',
  'divided over categories': 'verdeeld over categorieën',
  'A photo of the receipt is kept with it': 'Er is een foto van de bon bij bewaard',
  '🧾 receipt': '🧾 bon',
  'changed by you': 'door jou gewijzigd',
  'Details and tags': 'Details en labels',
  '‹ Newer': '‹ Nieuwer',
  '{from}–{to} of {total}': '{from}–{to} van {total}',
  'Older ›': 'Ouder ›',

  // Recurring
  Pattern: 'Patroon',
  'Not sure': 'Niet zeker',
  Paused: 'Gepauzeerd',
  'Not a pattern': 'Geen patroon',
  Stopped: 'Gestopt',
  'Name, e.g. Rent': 'Naam, bijv. Huur',
  'Name, e.g. Car repair': 'Naam, bijv. Autoreparatie',
  'I pay': 'Ik betaal',
  'I receive': 'Ik ontvang',
  'Amount in €': 'Bedrag in €',
  'next on': 'volgende op',
  on: 'op',
  Subscriptions: 'Abonnementen',
  '<b>{amount}</b> <small>a year</small>': '<b>{amount}</b> <small>per jaar</small>',
  '{amount} a month · {share}% of your income': '{amount} per maand · {share}% van je inkomen',
  'The repeating payments for services, most expensive per year first. A price rise is flagged when the price had been steady before.':
    'De terugkerende betalingen voor diensten, de duurste per jaar bovenaan. Een prijsverhoging wordt gemeld als de prijs daarvoor steeds gelijk was.',
  '{cadence} since {date} · paid {n}×': '{cadence} sinds {date} · {n}× betaald',
  '<tag>price went up</tag> {from} → <b>{to}</b> on {date} (+{pct}%)':
    '<tag>prijs verhoogd</tag> {from} → <b>{to}</b> op {date} (+{pct}%)',
  '{amount} a year': '{amount} per jaar',
  'Remove "{name}" from your patterns?': '"{name}" uit je patronen verwijderen?',
  Status: 'Status',
  Rhythm: 'Ritme',
  'Next expected': 'Volgende verwacht',
  'Show how this is predicted and its transactions': 'Bekijk hoe dit wordt voorspeld en welke transacties erbij horen',
  mortgage: 'hypotheek',
  investing: 'beleggen',
  insurance: 'verzekering',
  'Added by you': 'Door jou toegevoegd',
  '{category} · seen {n}× · last on {date}': '{category} · {n}× gezien · laatst op {date}',
  'until {date} (bank order)': 'tot en met {date} (opdracht bij de bank)',
  'until {date}': 'tot en met {date}',
  'your own': 'van jezelf',
  'confirmed by you': 'door jou bevestigd',
  'seen twice, waiting for the third': 'twee keer gezien, wacht op de derde',
  '{pct}% sure': '{pct}% zeker',
  Accept: 'Accepteren',
  Reject: 'Afwijzen',
  Pause: 'Pauzeren',
  Resume: 'Hervatten',
  'Use as pattern': 'Als patroon gebruiken',
  Recurring: 'Terugkerend',
  'Patterns we found in your transactions, and the ones you add yourself. Patterns feed your outlook and free to spend.':
    'Patronen die we in je transacties hebben gevonden, en de patronen die je zelf toevoegt. Patronen bepalen je vooruitblik en vrij te besteden.',
  '+ Plan a one-off': '+ Eenmalige betaling plannen',
  '+ Add pattern': '+ Patroon toevoegen',
  'Add an account first, under Admin.': 'Voeg eerst een rekening toe, onder Beheer.',
  'Not sure: is this a pattern?': 'Niet zeker: is dit een patroon?',
  'Found with less certainty. Accept to use it in your outlook, or reject it.':
    'Met minder zekerheid gevonden. Accepteer het om het in je vooruitblik te gebruiken, of wijs het af.',
  'Announced and scheduled': 'Aangekondigd en gepland',
  'Direct debits that were announced with an invoice, and payment orders scheduled at the bank. Exact amounts and dates: they take the place of a prediction, and leave the list when the booking arrives.':
    'Automatische incasso’s die met een factuur zijn aangekondigd, en betaalopdrachten die bij de bank zijn ingepland. Exacte bedragen en datums: ze komen in de plaats van een voorspelling en verdwijnen uit de lijst zodra de boeking binnen is.',
  'direct debit': 'automatische incasso',
  'order · {cadence}': 'opdracht · {cadence}',
  'order · once': 'opdracht · eenmalig',
  'replaces the predicted {amount} of {date}': 'vervangt de voorspelde {amount} van {date}',
  'paid {n}×': '{n}× betaald',
  'Booked ›': 'Geboekt ›',
  Cancelled: 'Geannuleerd',
  'Planned one-offs': 'Geplande eenmalige bedragen',
  'Single payments or incomes you expect. They count in your outlook and free to spend until their date has passed.':
    'Losse betalingen of inkomsten die je verwacht. Ze tellen mee in je vooruitblik en vrij te besteden tot hun datum voorbij is.',
  'Used to predict when money comes in.': 'Hiermee voorspellen we wanneer er geld binnenkomt.',
  Payments: 'Betalingen',
  'Used to predict upcoming payments and your free-to-spend amount.':
    'Hiermee voorspellen we komende betalingen en je vrij te besteden bedrag.',
  'Not used': 'Niet gebruikt',
  'Paused, stopped, or marked as not a pattern. Not used in predictions.':
    'Gepauzeerd, gestopt of gemarkeerd als geen patroon. Niet gebruikt in voorspellingen.',

  // A payment divided over categories (parts.tsx)
  'Divide over categories': 'Verdelen over categorieën',
  'Stays in {category}': 'Blijft in {category}',
  'Make it one payment again': 'Weer één betaling van maken',
  'One payment for several things, or cash you spent on different things? Give a part of it a category of its own. Your insights and budgets count each part where it belongs.':
    'Eén betaling voor meerdere dingen, of contant geld dat je aan verschillende dingen hebt uitgegeven? Geef een deel ervan een eigen categorie. Je inzicht en budgetten tellen elk deel mee waar het hoort.',
  'Divide this payment': 'Deze betaling verdelen',
  'Category of part {n}': 'Categorie van deel {n}',
  'Choose a category': 'Kies een categorie',
  'Amount of part {n}': 'Bedrag van deel {n}',
  'Remove part': 'Deel verwijderen',
  'That is {amount} more than the payment.': 'Dat is {amount} meer dan de betaling.',
  '{amount} stays in {category}.': '{amount} blijft in {category}.',
  'Add a part': 'Deel toevoegen',

  // An amount or percentage changed where it is shown (inline.tsx)
  'Type a percentage, for example 2.25': 'Typ een percentage, bijvoorbeeld 2,25',
  'Type a percentage, for example 10': 'Typ een percentage, bijvoorbeeld 10',
  'Type an amount, for example 250': 'Typ een bedrag, bijvoorbeeld 250',
  'not set': 'niet ingesteld',
  'Change {what}, now {value}': '{what} wijzigen, nu {value}',
  'Change {what}, not set': '{what} wijzigen, niet ingesteld',
  'Change {what}': '{what} wijzigen',
  'Set one': 'Instellen',
  '{label} in percent': '{label} in procenten',
  '{label} in euros': '{label} in euro’s',

  // What a term means (term.tsx)
  'What does this mean?': 'Wat betekent dit?',

  // What a pattern is for and when it ends (details.tsx)
  'a payment order': 'een betaalopdracht',
  'a direct debit': 'een automatische incasso',
  'an order': 'een opdracht',
  'Your bank has {order} for this to your {account}, with its last payment on <b>{date}</b>.':
    'Je bank heeft hiervoor {order} naar je {account}, met de laatste betaling op <b>{date}</b>.',
  'Your bank has {order} for this from your {account}, with its last payment on <b>{date}</b>.':
    'Je bank heeft hiervoor {order} vanaf je {account}, met de laatste betaling op <b>{date}</b>.',
  'Your bank has {order} for this to {account}, with its last payment on <b>{date}</b>.':
    'Je bank heeft hiervoor {order} naar {account}, met de laatste betaling op <b>{date}</b>.',
  'Your bank has {order} for this, with its last payment on <b>{date}</b>.':
    'Je bank heeft hiervoor {order}, met de laatste betaling op <b>{date}</b>.',
  'Your bank has {order} for this to your {account}, without an end date.':
    'Je bank heeft hiervoor {order} naar je {account}, zonder einddatum.',
  'Your bank has {order} for this from your {account}, without an end date.':
    'Je bank heeft hiervoor {order} vanaf je {account}, zonder einddatum.',
  'Your bank has {order} for this to {account}, without an end date.':
    'Je bank heeft hiervoor {order} naar {account}, zonder einddatum.',
  'Your bank has {order} for this, without an end date.': 'Je bank heeft hiervoor {order}, zonder einddatum.',
  'About this payment': 'Over deze betaling',
  'About this income': 'Over dit inkomen',
  'Only you see this. The bank shows who is paid, not what it is for or when it stops.':
    'Alleen jij ziet dit. De bank laat zien wie er wordt betaald, niet waarvoor het is of wanneer het stopt.',
  'What it is for <small>(optional)</small>': 'Waar het voor is <small>(optioneel)</small>',
  'Solar panels, paying back a loan …': 'Zonnepanelen, een lening aflossen …',
  'Rent from the attic room …': 'Huur van de zolderkamer …',
  'Last payment <small>(optional)</small>': 'Laatste betaling <small>(optioneel)</small>',
  'Last time it comes <small>(optional)</small>': 'Laatste keer dat het komt <small>(optioneel)</small>',
  'The last payment comes from the payment you scheduled: <b>{date}</b>. Change it under <a>Pay, Scheduled</a>.':
    'De laatste betaling komt uit de betaling die je hebt gepland: <b>{date}</b>. Wijzig die onder <a>Betalen, Gepland</a>.',
  'The last payment comes from the payment you scheduled, which has no end date. Change it under <a>Pay, Scheduled</a>.':
    'De laatste betaling komt uit de betaling die je hebt gepland, en die heeft geen einddatum. Wijzig die onder <a>Betalen, Gepland</a>.',
  'The last payment comes from the payment order: <b>{date}</b>. Change it at your bank.':
    'De laatste betaling komt uit de betaalopdracht: <b>{date}</b>. Wijzig die bij je bank.',
  'The last payment comes from the payment order, which has no end date. Change it at your bank.':
    'De laatste betaling komt uit de betaalopdracht, en die heeft geen einddatum. Wijzig die bij je bank.',
  "Leave the date empty to use your bank's date, {date}. A date of your own comes first.":
    'Laat de datum leeg om de datum van je bank te gebruiken, {date}. Een eigen datum gaat voor.',
  'What is it for?': 'Waar is het voor?',
  'What is it for, and does it stop one day?': 'Waar is het voor, en stopt het een keer?',
  'Add what it is for': 'Voeg toe waar het voor is',
  'Add what it is for or a last payment': 'Voeg toe waar het voor is of een laatste betaling',
  For: 'Voor',
  Ended: 'Afgelopen',
  'Last one': 'Laatste',
  '· from the payment you scheduled': '· uit de betaling die je hebt gepland',
  '· from the payment order at your bank': '· uit de betaalopdracht bij je bank',
  '· from your bank': '· van je bank',
  '· set by you': '· door jou ingesteld',
  'Until then it counts once in your outlook and free to spend; after that {amount} a month stays with you.':
    'Tot die tijd telt het mee in je vooruitblik en vrij te besteden; daarna houd je {amount} per maand over.',
  'Until then it counts once in your outlook and free to spend; after that {amount} each time stays with you.':
    'Tot die tijd telt het mee in je vooruitblik en vrij te besteden; daarna houd je elke keer {amount} over.',
  'Until then it counts once in your outlook and free to spend, and not after it.':
    'Tot die tijd telt het mee in je vooruitblik en vrij te besteden, en daarna niet meer.',
  'It comes from a payment you scheduled, without an end date. Change it under <a>Pay, Scheduled</a>.':
    'Het komt uit een betaling die je hebt gepland, zonder einddatum. Wijzig die onder <a>Betalen, Gepland</a>.',
  'It comes from a payment order at your bank, without an end date. Change it at your bank.':
    'Het komt uit een betaalopdracht bij je bank, zonder einddatum. Wijzig die bij je bank.',
};
