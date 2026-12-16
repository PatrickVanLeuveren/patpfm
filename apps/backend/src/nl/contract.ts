/**
 * The refusals of the API contract (the errorMessage of each field in packages/api-contract), and
 * the fixed refusals written in the routes and the logic outside the money part. They are
 * translated when the answer leaves (see the `preSerialization` hook in app.ts).
 */
export const contract: Record<string, string> = {
  // ---- Signing in and the settings of a user
  'Fill in your name': 'Vul je naam in',
  'Fill in your password': 'Vul je wachtwoord in',
  'Wrong name or password': 'Naam of wachtwoord klopt niet',
  'Wrong password': 'Wachtwoord klopt niet',
  'Too many attempts. Try again in 15 minutes.': 'Te veel pogingen. Probeer het over 15 minuten opnieuw.',
  'Choose one of the themes: violet, ocean, forest, sunset, rose, slate':
    "Kies een van de thema's: violet, ocean, forest, sunset, rose, slate",
  'Choose light, dark or the same as your device': 'Kies licht, donker of hetzelfde als je apparaat',
  'Send the preferences to change, for example {"safetyBuffer": 25000}':
    'Stuur de voorkeuren die je wilt wijzigen, bijvoorbeeld {"safetyBuffer": 25000}',

  // ---- Goals, setting aside and the financial month
  'Give the goal a name (80 characters at most)': 'Geef het doel een naam (maximaal 80 tekens)',
  'Fill in the amount you want to save': 'Vul het bedrag in dat je wilt sparen',
  'Choose the date you want to have it by': 'Kies de datum waarop je het bij elkaar wilt hebben',
  'Choose the date you start saving': 'Kies de datum waarop je begint met sparen',
  'Fill in what you have saved so far (0 or more)': 'Vul in wat je tot nu toe hebt gespaard (0 of meer)',
  'Fill in what to set aside each month (0 or more)': 'Vul in wat je elke maand opzijzet (0 of meer)',
  'Fill in an amount to add or take out': 'Vul een bedrag in om erbij te doen of eraf te halen',
  'smoothBills must be true or false': 'smoothBills moet true of false zijn',
  'Choose done, skip or transfer': 'Kies done, skip of transfer',
  'Fill in an amount of 0 or more for each goal': 'Vul voor elk doel een bedrag van 0 of meer in',
  'Choose apply or dismiss': 'Kies apply of dismiss',
  'There is nothing to answer': 'Er valt niets te beantwoorden',

  // ---- Products and life events
  'Choose mortgage, investment or insurance': 'Kies mortgage, investment of insurance',
  'Choose a life event': 'Kies een levensgebeurtenis',
  'Answer with confirmed or dismissed': 'Antwoord met confirmed of dismissed',
  'done is the list of points ticked off': 'done is de lijst met afgevinkte punten',
  'Fill in an amount per month of at most €20,000': 'Vul een bedrag per maand in van maximaal € 20.000',
  'Fill in the price of the home, from €10,000 to €5,000,000':
    'Vul de prijs van de woning in, van € 10.000 tot € 5.000.000',
  'Fill in your gross income a year, up to €1,000,000': 'Vul je bruto jaarinkomen in, tot € 1.000.000',
  'Fill in the gross income a year of your partner': 'Vul het bruto jaarinkomen van je partner in',
  'Fill in the gross income a year of your partner, or leave it empty':
    'Vul het bruto jaarinkomen van je partner in, of laat het leeg',
  'Fill in an interest rate from 0 to 15%': 'Vul een rentepercentage in van 0 tot 15%',
  'Choose how long the rate is fixed': 'Kies de rentevaste periode',
  'Choose the energy label': 'Kies het energielabel',
  'Say whether you are all from 18 to 35 and buy a first home':
    'Geef aan of jullie allemaal 18 tot en met 35 jaar zijn en een eerste woning kopen',
  'Fill in a premium of at most €1,000 a month': 'Vul een premie in van maximaal € 1.000 per maand',
  'Fill in a premium of at most €1,000 a month, or leave it empty':
    'Vul een premie in van maximaal € 1.000 per maand, of laat het leeg',

  // ---- Nudges and their rules
  'Say whether it helped: true or false': 'Geef aan of het hielp: true of false',
  'Choose when the rule is checked': 'Kies wanneer de regel wordt gecontroleerd',
  'Choose a day of the week': 'Kies een dag van de week',
  'Choose a day of the month (1 to 28)': 'Kies een dag van de maand (1 tot en met 28)',
  'Complete every condition: a comparison with a value or with another calculation':
    'Maak elke voorwaarde af: een vergelijking met een waarde of met een andere berekening',
  'Choose a calculation for every condition': 'Kies voor elke voorwaarde een berekening',
  'Choose when the rule may repeat': 'Kies wanneer de regel zich mag herhalen',
  'Quiet period must be 0 to 365 days': 'De rustperiode moet 0 tot 365 dagen zijn',
  'Choose what the nudge offers': 'Kies wat het seintje aanbiedt',
  'Write the text of the button (40 characters at most)': 'Schrijf de tekst van de knop (maximaal 40 tekens)',
  'Choose the screen the button opens': 'Kies het scherm dat de knop opent',
  'Choose a part of that screen': 'Kies een onderdeel van dat scherm',
  'Give the rule a name (80 characters at most)': 'Geef de regel een naam (maximaal 80 tekens)',
  'A rule has one to five conditions': 'Een regel heeft één tot vijf voorwaarden',
  'Write a title (120 characters at most)': 'Schrijf een titel (maximaal 120 tekens)',
  'The text is too long (500 characters at most)': 'De tekst is te lang (maximaal 500 tekens)',
  'enabled must be true or false': 'enabled moet true of false zijn',
  'The condition needs a yes/no result: add a comparison':
    'De voorwaarde heeft een ja/nee-uitkomst nodig: voeg een vergelijking toe',
  'A chosen calculation has a problem; fix it first': 'Een gekozen berekening heeft een probleem; los dat eerst op',
  'A yes/no calculation needs no comparison': 'Een ja/nee-berekening heeft geen vergelijking nodig',
  'Complete every condition: comparison and value': 'Maak elke voorwaarde af: vergelijking en waarde',
  'Compare like with like: an amount with an amount, a percentage with a percentage':
    'Vergelijk gelijk met gelijk: een bedrag met een bedrag, een percentage met een percentage',
  'Rule not found': 'Regel niet gevonden',

  // ---- Calculations and widgets
  'Needs: choose 1 to 24 months of bank data': 'Nodig: kies 1 tot 24 maanden bankgegevens',
  'Needs: a regular income is yes or no': 'Nodig: een vast inkomen is ja of nee',
  'Choose what to show when it is not met': 'Kies wat je laat zien als er niet aan is voldaan',
  'The sentence is 160 characters at most': 'De zin is maximaal 160 tekens lang',
  'Choose the calculation to use instead': 'Kies de berekening die in plaats daarvan wordt gebruikt',
  'Give the calculation a name (80 characters at most)': 'Geef de berekening een naam (maximaal 80 tekens)',
  'Description is too long': 'De omschrijving is te lang',
  'Not a guard': 'Geen voorwaarde',
  'graph is missing or too large': 'graph ontbreekt of is te groot',
  'Not an id': 'Geen id',
  'Choose an example person': 'Kies een voorbeeldpersoon',
  'Choose how much bank data the example person has': 'Kies hoeveel bankgegevens de voorbeeldpersoon heeft',
  'Not an example person': 'Geen voorbeeldpersoon',
  'Blocks are connected in a circle': 'Blokken zijn in een kring verbonden',
  'Too many categories': 'Te veel categorieën',
  'Choose a period': 'Kies een periode',
  'Choose when': 'Kies wanneer',
  'Choose a tag': 'Kies een label',
  'Choose a preference': 'Kies een voorkeur',
  'Choose what to read from the calendar': 'Kies wat je uit de kalender leest',
  'Choose how many months back': 'Kies hoeveel maanden terug',
  'Choose a typical month or the average': 'Kies een gewone maand of het gemiddelde',
  'Choose which spending': 'Kies welke uitgaven',
  'Choose what to round up to': 'Kies waarop je naar boven afrondt',
  'Choose what to read from your income': 'Kies wat je uit je inkomen leest',
  'Choose what happened to the bill': 'Kies wat er met de rekening is gebeurd',
  'Choose which accounts': 'Kies welke rekeningen',
  'Choose a goal': 'Kies een doel',
  'That goal no longer exists': 'Dat doel bestaat niet meer',
  'Choose a calculation': 'Kies een berekening',
  'This calculation would use itself': 'Deze berekening zou zichzelf gebruiken',
  'Calculations are nested too deep': 'Berekeningen zijn te diep in elkaar genest',
  'That calculation no longer exists': 'Die berekening bestaat niet meer',
  'The calculation it uses has a problem': 'De berekening die het gebruikt heeft een probleem',
  'Unknown block': 'Onbekend blok',
  'Unknown calculation': 'Onbekende berekening',
  'You have 40 widgets; remove one first': 'Je hebt 40 widgets; verwijder er eerst een',
  'Free to spend has not been calculated yet': 'Vrij te besteden is nog niet berekend',

  // ---- Can I afford it, budgets, measures
  'Fill in what it costs': 'Vul in wat het kost',
  'Choose the day you would pay': 'Kies de dag waarop je zou betalen',
  'Choose today or a later day': 'Kies vandaag of een latere dag',
  'Choose a category of spending': 'Kies een uitgavencategorie',
  'Choose which line of the check it is about': 'Kies over welke regel van de check het gaat',
  'Choose applied or not for me': 'Kies applied of not for me',
  'This measure has nothing to move': 'Bij deze maatregel valt niets over te boeken',
  'Choose transfer, repay or skip': 'Kies transfer, repay of skip',
  'This offer can only go to savings': 'Dit aanbod kan alleen naar je spaargeld',
  'You already answered this one': 'Deze heb je al beantwoord',
  'There is no debt to repay extra on now': 'Er is nu geen schuld om extra op af te lossen',

  // ---- Trips, net worth, the review, challenges
  'Give the trip a name of at most 30 letters, digits, spaces or dashes':
    'Geef de reis een naam van maximaal 30 letters, cijfers, spaties of streepjes',
  'Choose the first day of the trip': 'Kies de eerste dag van de reis',
  'Choose the last day of the trip': 'Kies de laatste dag van de reis',
  'The last day is before the first day': 'De laatste dag ligt voor de eerste dag',
  'You already have a trip with this name': 'Je hebt al een reis met deze naam',
  'Choose whether it is something you own or something you owe':
    'Kies of het iets is wat je bezit of iets wat je schuldig bent',
  'Choose what kind of thing it is': 'Kies wat voor iets het is',
  'Give it a name': 'Geef het een naam',
  'Give it a name of at most 60 characters': 'Geef het een naam van maximaal 60 tekens',
  'Give an amount above 0, in cents': 'Geef een bedrag boven 0, in centen',
  'Give a month as 2026-11 or a year as 2026': 'Geef een maand als 2026-11 of een jaar als 2026',
  'Give a month or a year that has started': 'Geef een maand of een jaar dat al begonnen is',
  'Choose a challenge': 'Kies een uitdaging',

  // ---- Savings pots
  'Choose a savings account': 'Kies een spaarrekening',
  'Give the pot a name (40 characters at most)': 'Geef het potje een naam (maximaal 40 tekens)',
  'Fill in an amount of 0 or more': 'Vul een bedrag van 0 of meer in',
  'Choose where the money comes from': 'Kies waar het geld vandaan komt',
  'Choose where the money goes': 'Kies waar het geld naartoe gaat',
  'Fill in an amount above 0': 'Vul een bedrag boven 0 in',

  // ---- Ask, transactions, receipts and parts
  'Type a question of at most 200 characters': 'Typ een vraag van maximaal 200 tekens',
  'Send the photo as a picture of at most 800 KB': 'Stuur de foto als afbeelding van maximaal 800 kB',
  'Choose a category for every part': 'Kies voor elk deel een categorie',
  'Fill in an amount for every part': 'Vul voor elk deel een bedrag in',
  'A note is at most 80 characters': 'Een notitie is maximaal 80 tekens lang',
  'Send one to ten parts, each with a category and an amount':
    'Stuur één tot tien delen, elk met een categorie en een bedrag',
  'Send status, purpose and/or endDate': 'Stuur status, purpose en/of endDate',
  'status must be active, paused or rejected': 'status moet active, paused of rejected zijn',
  'Only a payment you made can be divided over categories':
    'Je kunt alleen een betaling die je zelf hebt gedaan over categorieën verdelen',
  'No receipt with this transaction': 'Bij deze transactie zit geen bon',
  'name (text), balance (integer cents), inFreeToSpend (true/false), type and status (active/archived) are accepted':
    'name (tekst), balance (hele centen), inFreeToSpend (true/false), type en status (active/archived) worden geaccepteerd',
  'Merchant data is shared by all users; only an administrator can change it':
    'Gegevens van winkels en bedrijven worden door alle gebruikers gedeeld; alleen een beheerder kan ze wijzigen',

  // ---- The feed of transactions
  'source is a short name': 'source is een korte naam',
  'historical is true or false': 'historical is true of false',
  'Every transaction needs an externalId': 'Elke transactie heeft een externalId nodig',
  'Every transaction needs an accountRef': 'Elke transactie heeft een accountRef nodig',
  'Every transaction needs a bookingDate (YYYY-MM-DD)': 'Elke transactie heeft een bookingDate (YYYY-MM-DD) nodig',
  'Every transaction needs an amount in whole cents': 'Elke transactie heeft een bedrag in hele centen nodig',
  'Every transaction needs a description': 'Elke transactie heeft een omschrijving nodig',
  'currency is a three-letter code': 'currency is een code van drie letters',
  'counterpartyName is text': 'counterpartyName is tekst',
  'counterpartyAccount is text': 'counterpartyAccount is tekst',
  'status is pending or booked': 'status is pending of booked',
  'transactions must be an array of at most 50000 items': 'transactions moet een lijst zijn van maximaal 50000 items',
  'Say yes or no': 'Zeg ja of nee',
  'Say whether you cancelled it': 'Geef aan of je het hebt opgezegd',
  'Give the trial a name (40 characters at most)': 'Geef de proefperiode een naam (maximaal 40 tekens)',
  'Fill in the day the trial ends': 'Vul de dag in waarop de proefperiode eindigt',
  'Fill in what it costs after the trial': 'Vul in wat het kost na de proefperiode',
  'Choose a month or a year': 'Kies per maand of per jaar',
  'Fill in the name the other one signs in with': 'Vul de naam in waarmee de ander inlogt',
  'Choose from your own accounts': 'Kies uit je eigen rekeningen',
  'month is the first day of a month': 'month is de eerste dag van een maand',
};
