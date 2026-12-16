/**
 * Nudges and what writes them: goals, challenges, reminders, subscriptions, set-aside, extra money,
 * life events and their plans, allowances.
 *
 * The title and body of a rule the app adds itself are here too, under the English wording exactly
 * as the rule has it, with its `{{placeholders}}`: a nudge is written from the Dutch one for a Dutch
 * user (`wording` in nudges.ts). That holds for the rules of every part of the app, also the ones
 * defined in another file (named above each group).
 */
export const nudges: Record<string, string> = {
  // ---- nudges.ts: values and buttons
  yes: 'ja',
  no: 'nee',
  'See where it goes': 'Bekijk waar het heen gaat',
  'Check or pause it': 'Controleer of pauzeer',
  'Set it aside': 'Zet het opzij',
  'Try again': 'Probeer opnieuw',
  'Pause or move it': 'Pauzeer of verzet',
  'Pay it now': 'Betaal nu',
  'Choose an account': 'Kies een rekening',
  'See your financial month': 'Bekijk je financiële maand',
  'Renew permission': 'Verleng toestemming',
  'Review it': 'Bekijk het',
  'Move it to savings': 'Zet het op je spaarrekening',
  'Adjust your goal': 'Pas je doel aan',
  'See your mortgage': 'Bekijk je hypotheek',
  'Update the value': 'Werk de waarde bij',
  'Add the value': 'Vul de waarde in',
  'See the policy': 'Bekijk de polis',
  'See the loan': 'Bekijk de lening',
  'Fill in what is left': 'Vul in wat er nog openstaat',
  'See it': 'Bekijk',
  'Send a reminder': 'Stuur een herinnering',
  'Pay it': 'Betaal',
  'Answer under Goals': 'Geef antwoord bij Doelen',
  'See what it takes': 'Bekijk wat ervoor nodig is',
  'See the check': 'Bekijk de check',
  'See what to do': 'Bekijk wat je moet doen',
  'Try another': 'Probeer een andere',
  'See how to prevent it': 'Bekijk hoe je het voorkomt',
  'See your budgets': 'Bekijk je budgetten',
  'See your savings': 'Bekijk je spaargeld',
  'Adjust your goals': 'Pas je doelen aan',
  'Move them to savings': 'Zet ze op je spaarrekening',
  'See how it adds up': 'Bekijk hoe het is opgebouwd',

  // ---- nudges.ts: the starter rules
  "{{name}} didn't come in 👀": '{{name}} is niet binnengekomen 👀',
  'We expected {{amount}} on {{date}}. Cancelled it? Pause it under Recurring so your outlook stays right.':
    'We verwachtten {{amount}} op {{date}}. Opgezegd? Pauzeer het bij Terugkerend, dan blijft je vooruitblik kloppen.',
  'Heads up: {{value}} left until payday': 'Let op: nog {{value}} tot je betaaldag',
  "That's {{per_day}} a day. Maybe a quiet week? 🫶": 'Dat is {{per_day}} per dag. Misschien een rustig weekje? 🫶',
  "You're spending {{value}} more than last month 📈": 'Je geeft {{value}} meer uit dan vorige maand 📈',
  'Compared with the same days last month. Check Insights to see where it goes.':
    'Vergeleken met dezelfde dagen vorige maand. Kijk bij Inzicht waar het heen gaat.',

  // ---- routes/nudges.ts: trying a rule
  'Add a savings goal first: this rule runs for each goal':
    'Voeg eerst een spaardoel toe: deze regel loopt voor elk doel',
  'There was not enough money in the account.': 'Er stond niet genoeg geld op de rekening.',
  'Summer trip, New laptop': 'Zomervakantie, Nieuwe laptop',

  // ---- goals.ts and routes/goals.ts
  '{{goal}}: {{milestone}} saved 🎉': '{{goal}}: {{milestone}} gespaard 🎉',
  "That's {{balance}} of your {{target}} target. Keep it up!":
    'Dat is {{balance}} van je doel van {{target}}. Ga zo door!',
  '{{goal}} is falling behind 🐢': '{{goal}} loopt achter 🐢',
  "You're at {{value}} of where you should be by now. Setting aside {{needed_per_month}} a month gets you to {{target}} by {{target_date}}.":
    'Je zit op {{value}} van waar je nu zou moeten zijn. Met {{needed_per_month}} per maand opzij kom je op {{target}} op {{target_date}}.',
  'You can take out {amount} at most': 'Je kunt er hooguit {amount} uit halen',
  'Unknown category': 'Onbekende categorie',
  'The target date must be after the start date': 'De einddatum moet na de startdatum liggen',
  'A point of a plan needs its life event': 'Bij een punt van een plan hoort de levensgebeurtenis',
  'Unknown life event': 'Onbekende levensgebeurtenis',
  'Send either a new balance or an amount to add, not both':
    'Stuur een nieuw saldo of een bedrag om toe te voegen, niet allebei',

  // ---- challenges.ts
  'A no-spend weekend': 'Een weekend zonder uitgaven',
  'A week under your usual': 'Een week onder je gemiddelde',
  'A euro more each week': 'Elke week een euro meer',
  'You stopped it.': 'Je bent ermee gestopt.',
  '{n} day': '{n} dag',
  '{n} days': '{n} dagen',
  'You spent {amount} this weekend.': 'Je hebt dit weekend {amount} uitgegeven.',
  'A whole weekend without spending.': 'Een heel weekend niets uitgegeven.',
  'Starts on Saturday, in {days}.': 'Begint zaterdag, over {days}.',
  'Nothing spent so far. {days} to go.': 'Nog niets uitgegeven. Nog {days} te gaan.',
  'You spent {amount}, over your usual {usual}.': 'Je hebt {amount} uitgegeven, meer dan je gemiddelde van {usual}.',
  'You spent {amount}, {less} under your usual.': 'Je hebt {amount} uitgegeven, {less} onder je gemiddelde.',
  '{amount} of {usual} spent, {left} left for {days}.': '{amount} van {usual} uitgegeven, nog {left} voor {days}.',
  'Week {week} asked for {asked} to savings; {saved} went.':
    'In week {week} moest er {asked} naar je spaarrekening; het werd {saved}.',
  'Four weeks, each with a euro more to savings.': 'Vier weken, elke week een euro meer gespaard.',
  'Week {week} of {weeks}: {saved} to savings, done for this week.':
    'Week {week} van {weeks}: {saved} gespaard, klaar voor deze week.',
  'Week {week} of {weeks}: {saved} of {asked} to savings.': 'Week {week} van {weeks}: {saved} van {asked} gespaard.',
  'Spend nothing on {day} and the Sunday after it. Rent, subscriptions and other fixed costs do not count.':
    'Geef niets uit op {day} en de zondag erna. Huur, abonnementen en andere vaste lasten tellen niet mee.',
  'Seven days, from today, in which you spend less than the {amount} a week costs you on average. Fixed costs do not count.':
    'Zeven dagen, vanaf vandaag, waarin je minder uitgeeft dan de {amount} die een week je gemiddeld kost. Vaste lasten tellen niet mee.',
  'Four weeks, from today: {amount} to your savings account in the first week, and each week a euro more than the week before.':
    'Vier weken, vanaf vandaag: {amount} naar je spaarrekening in de eerste week, en elke week een euro meer dan de week ervoor.',
  'This challenge is already running': 'Deze uitdaging loopt al',
  'This challenge cannot be started yet': 'Deze uitdaging kun je nog niet starten',
  'You made it: {challenge}': 'Gelukt: {challenge}',
  'Not this time: {challenge}': 'Deze keer niet: {challenge}',
  '{progress} Ready for the next one?': '{progress} Klaar voor de volgende?',
  '{progress} You can start it again whenever you like.': '{progress} Je kunt hem opnieuw starten wanneer je wilt.',

  // ---- reminders.ts
  'Student travel product': 'Studentenreisproduct',
  'The app sees student finance from DUO on your account; it does not know whether you still study.':
    'De app ziet studiefinanciering van DUO op je rekening; of je nog studeert weet de app niet.',
  'The app sees no student finance on your accounts.': 'De app ziet geen studiefinanciering op je rekeningen.',
  'See it at DUO ↗': 'Bekijk het bij DUO ↗',
  'It is in order': 'Het is in orde',
  'Stop it in time': 'Zet het op tijd stop',
  'Your student finance from DUO last came in in {month}. If you stopped studying: the student travel product does not stop by itself. Stop it at a pick-up machine, or DUO fines every half month it stays on your OV-chipkaart.':
    'Je studiefinanciering van DUO kwam voor het laatst binnen in {month}. Ben je gestopt met studeren? Het studentenreisproduct stopt niet vanzelf. Zet het stop bij een ophaalautomaat, anders krijg je van DUO een boete voor elke halve maand dat het op je OV-chipkaart staat.',
  'How to stop it ↗': 'Zo zet je het stop ↗',
  'I stopped it': 'Ik heb het stopgezet',
  'You get student finance and pay little for public transport.':
    'Je krijgt studiefinanciering en betaalt weinig voor het openbaar vervoer.',
  'You get student finance and pay about {amount} a month for public transport. With the student travel product you travel free on weekdays or in the weekend, and at a discount the rest of the time: check that it is on your OV-chipkaart and that week or weekend fits when you travel.':
    'Je krijgt studiefinanciering en betaalt ongeveer {amount} per maand voor het openbaar vervoer. Met het studentenreisproduct reis je gratis door de week of in het weekend, en de rest van de tijd met korting: controleer of het op je OV-chipkaart staat en of week of weekend past bij wanneer je reist.',
  'Tax return {year}': 'Belastingaangifte {year}',
  'The app sees your salary after tax, not what was withheld. The return at the Tax Office is filled in for you; check it and send it.':
    'De app ziet je nettosalaris, niet wat er is ingehouden. De aangifte bij de Belastingdienst is al voor je ingevuld; controleer hem en verstuur hem.',
  'File at the Tax Office ↗': 'Doe aangifte bij de Belastingdienst ↗',
  'I filed': 'Ik heb aangifte gedaan',
  'The return is filed from 1 March until 1 May.': 'Aangifte doen kan van 1 maart tot 1 mei.',
  'The app sees no salary in {year}.': 'De app ziet geen salaris in {year}.',
  'You may get money back': 'Je krijgt misschien geld terug',
  'You had salary in {months} of the 12 months of {year}.': 'Je had salaris in {months} van de 12 maanden van {year}.',
  'About {amount} of salary came in in {year}.': 'In {year} kwam er ongeveer {amount} aan salaris binnen.',
  'With a side job or part of a year at work, more wage tax is often withheld than you owe, and you only get it back by filing. Before 1 May; without a letter from the Tax Office it can also be done later, up to five years back.':
    'Met een bijbaan of als je een deel van het jaar werkte, is er vaak meer loonbelasting ingehouden dan nodig, en dat krijg je alleen terug door aangifte te doen. Vóór 1 mei; zonder brief van de Belastingdienst kan het ook later, tot vijf jaar terug.',
  'Open until 1 May': 'Kan tot 1 mei',
  'The return over {year} can be filed from 1 March and has to be in before 1 May when the Tax Office asked you for it. Without a letter you may still file: it can get you money back.':
    'De aangifte over {year} kun je vanaf 1 maart doen en moet vóór 1 mei binnen zijn als de Belastingdienst je erom heeft gevraagd. Ook zonder brief mag je aangifte doen: het kan je geld opleveren.',

  // ---- subscriptions.ts
  '{{name}} now costs {{amount}} 📈': '{{name}} kost nu {{amount}} 📈',
  'It was {{old}}: {{increase}} more each time, {{per_year}} more a year. Still worth it? Recurring shows all your subscriptions.':
    'Het was {{old}}: {{increase}} meer per keer, {{per_year}} meer per jaar. Nog steeds de moeite waard? Bij Terugkerend zie je al je abonnementen.',
  '{{amount}} extra came in 🎁': 'Er kwam {{amount}} extra binnen 🎁',
  'From {{name}}. {{share}} of it would be {{part}}: moved to savings now, it does not blend into everyday spending.':
    'Van {{name}}. {{share}} daarvan is {{part}}: zet je dat nu op je spaarrekening, dan gaat het niet op aan dagelijkse uitgaven.',
  Subscription: 'Abonnement',
  someone: 'iemand',

  // ---- setaside.ts and routes/setaside.ts
  'A bill': 'Een rekening',
  Payday: 'Betaaldag',
  'Payday 💸 Move {{set_aside}} to your goals first': 'Betaaldag 💸 Zet eerst {{set_aside}} opzij voor je doelen',
  'Your {{income}} is in. Set aside {{set_aside}} for {{goals}} now, and spend what is left without the guilt. Tick it off under Goals.':
    'Je {{income}} is binnen. Zet nu {{set_aside}} opzij voor {{goals}}, en geef de rest zonder schuldgevoel uit. Vink het af bij Doelen.',
  'Savings goals: {goals}': 'Spaardoelen: {goals}',
  'This payday is already answered': 'Deze betaaldag is al afgehandeld',
  'A transfer for this payday is under way. Wait for its outcome.':
    'Er loopt al een overboeking voor deze betaaldag. Wacht op de uitkomst.',

  // ---- extra.ts
  'A personal loan may cost at most {pct}% of what you repay early ({fee}); many lenders charge nothing. Ask your lender to lower the payment or end the loan sooner.':
    'Bij een persoonlijke lening mag vervroegd aflossen hooguit {pct}% kosten van wat je aflost ({fee}); veel kredietverstrekkers rekenen niets. Vraag je kredietverstrekker om het termijnbedrag te verlagen of de lening eerder te laten eindigen.',
  'Revolving credit can be repaid at any time without a fee. What you repay can be drawn again, so the limit stays.':
    'Een doorlopend krediet kun je altijd zonder kosten aflossen. Wat je aflost kun je weer opnemen, dus de limiet blijft.',
  'An energy-saving loan can usually be repaid early without a fee.':
    'Een energiebespaarlening kun je meestal zonder kosten vervroegd aflossen.',
  'Check with your lender how an extra repayment is handled.':
    'Vraag bij je kredietverstrekker na hoe een extra aflossing wordt verwerkt.',
  'Most lenders let you repay {pct}% of the loan a year without a fee; {left} of that is left this year by the balance you filled in. Mortgage interest is usually deductible, so you gain a little less than shown. Your lender usually lowers the payment afterwards; change the balance here when they confirm it.':
    'Bij de meeste geldverstrekkers mag je per jaar {pct}% van de lening zonder kosten aflossen; volgens het saldo dat je hebt ingevuld is daar dit jaar nog {left} van over. Hypotheekrente is meestal aftrekbaar, dus je voordeel is iets kleiner dan hier staat. Je geldverstrekker verlaagt daarna meestal het maandbedrag; pas het saldo hier aan zodra dat is bevestigd.',
  'Your mortgage': 'Je hypotheek',

  // ---- lifeevents.ts and routes/lifeevents.ts
  'a notary': 'een notaris',
  'You paid {amount} to {name} on {day}.': 'Je hebt op {day} {amount} betaald aan {name}.',
  'You paid {amount} to {name}, a notary, on {day}.': 'Je hebt op {day} {amount} betaald aan {name}, een notaris.',
  'A new monthly payment of {amount} to {name} started on {day}.':
    'Op {day} is een nieuwe maandelijkse betaling van {amount} aan {name} begonnen.',
  'Did you buy a home? 🏡': 'Heb je een huis gekocht? 🏡',
  '{{evidence}} If you bought a home, say so under Goals and add your mortgage: the app then shows what is left to repay and warns you before your payment changes.':
    '{{evidence}} Heb je een huis gekocht? Geef het door bij Doelen en voeg je hypotheek toe: de app laat dan zien wat je nog moet aflossen en waarschuwt je voordat je maandbedrag verandert.',
  'Worked out under What you can borrow: the costs of buying ({costs}) and the part of the price above the mortgage ({above}).':
    'Berekend bij Wat je kunt lenen: de kosten koper ({costs}) en het deel van de prijs boven de hypotheek ({above}).',
  'Worked out under What you can borrow: the costs of buying ({costs}).':
    'Berekend bij Wat je kunt lenen: de kosten koper ({costs}).',
  'Worked out under What you can borrow: {loan} at {rate} over 30 years, {gross} a month before the interest back from the tax office.':
    'Berekend bij Wat je kunt lenen: {loan} tegen {rate} over 30 jaar, {gross} per maand vóór de renteaftrek via de Belastingdienst.',
  'Worked out under What you can borrow: with this income there is no mortgage to count.':
    'Berekend bij Wat je kunt lenen: met dit inkomen valt er geen hypotheek te berekenen.',
  'For {insured}, falling with the mortgage over 30 years. The premium depends on your age, your health and the amount: an example, fill in a quote.':
    'Voor {insured}, dalend met de hypotheek over 30 jaar. De premie hangt af van je leeftijd, je gezondheid en het bedrag: dit is een voorbeeld, vul een offerte in.',
  'The premium you filled in under What you can borrow, for {insured} falling with the mortgage over 30 years.':
    'De premie die je hebt ingevuld bij Wat je kunt lenen, voor {insured} dalend met de hypotheek over 30 jaar.',
  'Fill in the day: at most five years ago, or up to ten years ahead':
    'Vul de dag in: hooguit vijf jaar geleden, of tot tien jaar vooruit',
  'Unknown point of the plan': 'Onbekend punt van het plan',
  'Unknown change of the plan': 'Onbekende verandering van het plan',
  'This life event is already there on that day': 'Deze levensgebeurtenis staat er al op die dag',
  'What you can borrow is worked out for buying a home only':
    'Wat je kunt lenen wordt alleen berekend voor het kopen van een huis',

  // ---- routes/plans.ts
  'Give it a name (80 characters at most)': 'Geef het een naam (hooguit 80 tekens)',
  'Choose payment or income': 'Kies betaling of inkomen',
  'Choose how often it comes back': 'Kies hoe vaak het terugkomt',
  'Fill in the amount': 'Vul het bedrag in',
  'Choose the next date, today or later': 'Kies de volgende datum, vandaag of later',
  'Choose one of your accounts': 'Kies een van je rekeningen',
  'Choose a date, today or later': 'Kies een datum, vandaag of later',
  'Send categoryId and/or tags': 'Stuur categoryId en/of tags',
  'Tags: at most 10, each 1 to 30 letters, digits, spaces or dashes':
    'Labels: hooguit 10, elk 1 tot 30 letters, cijfers, spaties of streepjes',

  // ---- lifeplans.ts: moving in together
  'Moving in together': 'Gaan samenwonen',
  'Moved in together': 'Samen gaan wonen',
  'Moving costs': 'Verhuiskosten',
  'A van, boxes, the deposit for the new place and a few weeks of paying two rents.':
    'Een busje, dozen, de borg voor de nieuwe woning en een paar weken dubbele huur.',
  'Furnishing together': 'Samen inrichten',
  'What one of you does not have yet: a bigger bed, a sofa, kitchen things.':
    'Wat jullie nog niet hebben: een groter bed, een bank, keukenspullen.',
  'Agree who pays what, for example with a joint account for the shared costs.':
    'Spreek af wie wat betaalt, bijvoorbeeld met een gezamenlijke rekening voor de gedeelde kosten.',
  'Think about a cohabitation agreement at a notary: it settles what belongs to whom, and pension funds often ask for it for a partner pension.':
    'Denk na over een samenlevingscontract bij de notaris: daarin staat wat van wie is, en pensioenfondsen vragen er vaak om voor het partnerpensioen.',
  'Combine your insurance: one liability and one contents policy for the household.':
    'Voeg jullie verzekeringen samen: één aansprakelijkheids- en één inboedelverzekering voor het huishouden.',
  "Check your allowances: they count your partner's income too.":
    'Controleer je toeslagen: het inkomen van je partner telt ook mee.',
  'Give notice on the old home in time, so you do not pay two rents for long.':
    'Zeg de oude woning op tijd op, zodat je niet lang dubbele huur betaalt.',
  'Sharing the costs of the home': 'De woonlasten delen',
  'Together you pay for one home instead of two, so your share of the rent, energy, water and internet is about half of what you pay now. Worked out from your own housing payments.':
    'Samen betaal je voor één woning in plaats van twee, dus jouw deel van de huur, energie, water en internet is ongeveer de helft van wat je nu betaalt. Berekend uit je eigen woonlasten.',
  'Combined insurance and subscriptions': 'Samengevoegde verzekeringen en abonnementen',
  'One liability and one contents policy for the household, and subscriptions you no longer both pay. An example: set your own amount.':
    'Eén aansprakelijkheids- en één inboedelverzekering voor het huishouden, en abonnementen die jullie niet meer allebei betalen. Een voorbeeld: vul je eigen bedrag in.',

  // ---- lifeplans.ts: buying a home
  'Buying a home': 'Een huis kopen',
  'Bought a home': 'Een huis gekocht',
  'Costs of buying a home': 'Kosten koper',
  'The costs a mortgage does not cover: transfer tax (none for most first buyers under 35), the notary, a valuation and the mortgage advice. Often a few percent of the price.':
    'De kosten die je niet met een hypotheek betaalt: overdrachtsbelasting (niet voor de meeste starters onder de 35), de notaris, een taxatie en het hypotheekadvies. Vaak een paar procent van de koopprijs.',
  'Moving and furnishing': 'Verhuizen en inrichten',
  'Moving, a floor, curtains and the first jobs in the new home.':
    'Verhuizen, een vloer, gordijnen en de eerste klussen in het nieuwe huis.',
  'Find out what you can borrow: it depends on your income, the interest rate and the energy label of the home.':
    'Zoek uit wat je kunt lenen: dat hangt af van je inkomen, de rente en het energielabel van de woning.',
  'Get mortgage advice and compare offers from several lenders.':
    'Vraag hypotheekadvies en vergelijk offertes van meerdere geldverstrekkers.',
  'Take out a term life insurance, so the mortgage can still be paid if one of you dies.':
    'Sluit een overlijdensrisicoverzekering af, zodat de hypotheek betaald kan blijven als een van jullie overlijdt.',
  'Insure the building from the day you get the keys.': 'Verzeker de woning vanaf de dag dat je de sleutel krijgt.',
  'Once you have the keys, add your mortgage in the app.': 'Heb je de sleutel? Voeg dan je hypotheek toe in de app.',
  Mortgage: 'Hypotheek',
  'An example for a mortgage of about €300,000 at 4% over 30 years, with part of the interest back from the tax office. Set the amount from your mortgage offer.':
    'Een voorbeeld voor een hypotheek van ongeveer € 300.000 tegen 4% over 30 jaar, met een deel van de rente terug via de Belastingdienst. Vul het bedrag uit je hypotheekofferte in.',
  'No more rent': 'Geen huur meer',
  'The rent you pay now stops, often a month after you get the keys. Worked out from your own rent payments.':
    'De huur die je nu betaalt stopt, vaak een maand nadat je de sleutel krijgt. Berekend uit je eigen huurbetalingen.',
  'Building insurance, property tax and upkeep': 'Opstalverzekering, gemeentebelastingen en onderhoud',
  'As an owner you insure the building, pay property tax and the water board, and put money aside for upkeep. An example: set your own amount.':
    'Als eigenaar verzeker je de woning, betaal je onroerendezaakbelasting en waterschapsbelasting, en zet je geld opzij voor onderhoud. Een voorbeeld: vul je eigen bedrag in.',
  'Term life insurance': 'Overlijdensrisicoverzekering',
  'Pays off the mortgage, or part of it, if one of you dies. The premium depends on your age, your health and the amount: an example, fill in a quote.':
    'Lost de hypotheek af, of een deel ervan, als een van jullie overlijdt. De premie hangt af van je leeftijd, je gezondheid en het bedrag: dit is een voorbeeld, vul een offerte in.',

  // ---- lifeplans.ts: getting married
  'Getting married': 'Gaan trouwen',
  'Got married': 'Getrouwd',
  Wedding: 'Bruiloft',
  'The venue, food and drinks, clothes, rings and photos. It can be much less, or more: set your own budget.':
    'De locatie, eten en drinken, kleding, ringen en foto’s. Het kan veel minder, of meer: bepaal je eigen budget.',
  'Decide whether you want prenuptial terms: they are made at a notary before the wedding.':
    'Beslis of je huwelijkse voorwaarden wilt: die laat je vóór de bruiloft bij de notaris vastleggen.',
  'Make or update your wills.': 'Maak een testament of werk het bij.',
  'Check the partner pension and who benefits from your insurance policies.':
    'Controleer het partnerpensioen en wie de begunstigde is van je verzekeringen.',
  'Check your allowances: as partners you count as one household.':
    'Controleer je toeslagen: als partners tel je als één huishouden.',

  // ---- lifeplans.ts: a baby
  'A baby on the way': 'Een baby op komst',
  'A baby was born': 'Een baby geboren',
  'Baby things': 'Babyspullen',
  'A cot, a pram, a car seat, clothes and nappies for the first months.':
    'Een bedje, een kinderwagen, een autostoeltje, kleertjes en luiers voor de eerste maanden.',
  'Buffer for parental leave': 'Buffer voor ouderschapsverlof',
  'Part of parental leave is paid and part is not, so for a while less may come in.':
    'Ouderschapsverlof is deels betaald en deels onbetaald, dus een tijdje komt er misschien minder binnen.',
  'Add the baby to your health insurance: it is free for children.':
    'Meld de baby aan bij je zorgverzekering: voor kinderen is die gratis.',
  'Child benefit comes every quarter from the SVB once the baby is registered.':
    'Kinderbijslag krijg je elk kwartaal van de SVB zodra de baby is aangegeven.',
  'If you both work, arrange childcare and apply for the childcare allowance in time.':
    'Werken jullie allebei? Regel dan kinderopvang en vraag op tijd kinderopvangtoeslag aan.',
  'Plan your parental leave together, and what it means for your income.':
    'Plan samen jullie ouderschapsverlof, en wat het betekent voor je inkomen.',
  'Think about a term life insurance and a will that names a guardian.':
    'Denk na over een overlijdensrisicoverzekering en een testament waarin een voogd staat.',
  'Nappies, food and clothes': 'Luiers, voeding en kleding',
  'A young child costs about €200 to €300 a month in nappies, food, clothes and care products.':
    'Een jong kind kost ongeveer € 200 tot € 300 per maand aan luiers, voeding, kleding en verzorging.',
  'Child benefit': 'Kinderbijslag',
  'The SVB pays it every quarter, from the quarter after the birth: about €280 a quarter for a child under six.':
    'De SVB betaalt het elk kwartaal, vanaf het kwartaal na de geboorte: ongeveer € 280 per kwartaal voor een kind onder de zes.',
  'Childcare, after the allowance': 'Kinderopvang, na aftrek van de toeslag',
  'If you both work: daycare a few days a week, from when the leave ends. The childcare allowance pays back most of it, depending on your income. An example: set your own amount.':
    'Als jullie allebei werken: een paar dagen per week opvang, vanaf het einde van het verlof. De kinderopvangtoeslag vergoedt het grootste deel, afhankelijk van je inkomen. Een voorbeeld: vul je eigen bedrag in.',

  // ---- allowances.ts
  'Care allowance': 'Zorgtoeslag',
  'Rent allowance': 'Huurtoeslag',
  'Childcare allowance': 'Kinderopvangtoeslag',
  'You are 18 or older and have a Dutch health insurance. Your income before tax and, with a partner, theirs decide the amount.':
    'Je bent 18 jaar of ouder en hebt een Nederlandse zorgverzekering. Je toetsingsinkomen en, met een toeslagpartner, dat van je partner bepalen het bedrag.',
  'You are 18 or older and rent a home with its own front door, kitchen and toilet (not a room). Your income before tax, the rent and who lives with you decide the amount.':
    'Je bent 18 jaar of ouder en huurt een woning met een eigen voordeur, keuken en toilet (geen kamer). Je toetsingsinkomen, de huur en wie er bij je woont bepalen het bedrag.',
  'You and your partner both work, study or follow a course, and the childcare is registered. Your income and the hours decide the amount.':
    'Jij en je partner werken, studeren of volgen allebei een traject, en de kinderopvang is geregistreerd. Je toetsingsinkomen en het aantal uren bepalen het bedrag.',
  'You do get money from the Tax Office for an allowance; it does not say which.':
    'Je krijgt wel geld van Dienst Toeslagen voor een toeslag; er staat niet bij welke.',
  'You get {amount} a month.': 'Je krijgt {amount} per maand.',
  'Do the test calculation ↗': 'Maak een proefberekening ↗',
  'I applied': 'Ik heb het aangevraagd',
  'The app sees no health insurance premium on your accounts.': 'De app ziet geen zorgpremie op je rekeningen.',
  'There is {assets} on your accounts; above {limit} on 1 January there is no care allowance.':
    'Er staat {assets} op je rekeningen; boven {limit} op 1 januari krijg je geen zorgtoeslag.',
  '{amount} before tax together': 'samen {amount} bruto',
  '{amount} before tax': '{amount} bruto',
  'You pay a health insurance and get no care allowance.': 'Je betaalt een zorgverzekering en krijgt geen zorgtoeslag.',
  'About {income} a year comes in after tax; the limit is {limit}.':
    'Er komt ongeveer {income} per jaar netto binnen; de grens is {limit}.',
  'About {income} a year comes in after tax, well below the limit of {limit}: it can be up to {max} a month.':
    'Er komt ongeveer {income} per jaar netto binnen, ruim onder de grens van {limit}: het kan oplopen tot {max} per maand.',
  'With an income up to {limit} it can be up to {max} a month.':
    'Met een inkomen tot {limit} kan het oplopen tot {max} per maand.',
  'About {income} a year comes in after tax; whether that is below {limit} is on your payslip.':
    'Er komt ongeveer {income} per jaar netto binnen; of dat onder {limit} blijft, staat op je loonstrook.',
  'You pay a mortgage, not rent.': 'Je betaalt een hypotheek, geen huur.',
  'The app sees no rent on your accounts.': 'De app ziet geen huur op je rekeningen.',
  'There is {assets} on your accounts; above {limit} on 1 January there is no rent allowance.':
    'Er staat {assets} op je rekeningen; boven {limit} op 1 januari krijg je geen huurtoeslag.',
  'You pay about {rent} rent a month and get no rent allowance.':
    'Je betaalt ongeveer {rent} huur per maand en krijgt geen huurtoeslag.',
  'With about {income} a year coming in after tax, little or nothing is left of it.':
    'Met ongeveer {income} netto per jaar blijft er weinig of niets van over.',
  'It looks like the rent of a room, and a room gets no rent allowance; a home with its own front door, kitchen and toilet does.':
    'Het lijkt op de huur van een kamer, en voor een kamer krijg je geen huurtoeslag; voor een woning met een eigen voordeur, keuken en toilet wel.',
  'It becomes less as your income rises, without a fixed limit; with about {income} a year after tax it is worth working out.':
    'Het wordt minder naarmate je inkomen stijgt, zonder vaste grens; met ongeveer {income} netto per jaar loont het om het uit te rekenen.',
  'It becomes less as your income rises, without a fixed limit.':
    'Het wordt minder naarmate je inkomen stijgt, zonder vaste grens.',
  'The app sees no childcare on your accounts.': 'De app ziet geen kinderopvang op je rekeningen.',
  'You pay about {amount} a month for childcare and get no childcare allowance. It pays back part of it at every income, more at a lower one.':
    'Je betaalt ongeveer {amount} per maand voor kinderopvang en krijgt geen kinderopvangtoeslag. Die vergoedt bij elk inkomen een deel, en meer bij een lager inkomen.',
  'You may be missing out on {{name}} 💶': 'Je loopt misschien {{name}} mis 💶',
  '{{why_text}} The app cannot see everything it depends on: the test calculation of the Tax Office tells you in a few minutes.':
    '{{why_text}} De app ziet niet alles waar het van afhangt: met de proefberekening van Dienst Toeslagen weet je het in een paar minuten.',
  'Stopped studying? Stop your student travel product 🚆': 'Gestopt met studeren? Zet je studentenreisproduct stop 🚆',
  'two weeks left, until 1 May': 'nog twee weken, tot 1 mei',
  'you can file it now, until 1 May': 'je kunt nu aangifte doen, tot 1 mei',

  // ==== Rules that other files add: their wording is written here, the rule itself is theirs.

  // ---- measures.ts
  'Your balance is heading below your buffer 📉': 'Je saldo zakt straks onder je buffer 📉',
  'In the next 30 days it comes {{value}} short of the buffer you want to keep. Moving a payment or spending a little less now prevents it.':
    'In de komende 30 dagen kom je {{value}} tekort op de buffer die je wilt aanhouden. Een betaling verzetten of nu iets minder uitgeven voorkomt dat.',
  'This month is running expensive 🏃': 'Deze maand wordt duur 🏃',
  'At this pace you end the month {{value}} above what is normal for you. Slowing down now is easier than catching up later.':
    'In dit tempo eindig je de maand {{value}} boven wat voor jou normaal is. Nu afremmen is makkelijker dan later inhalen.',
  'Your savings rate is {{value}} 🪙': 'Je spaarquote is {{value}} 🪙',
  'That is the share of your income you kept over the last three months, below the {{threshold}}% you aim for. One fixed cost less or a monthly amount to a goal moves it most.':
    'Dat is het deel van je inkomen dat je de afgelopen drie maanden overhield, onder de {{threshold}}% waar je naar streeft. Eén vaste last minder of een maandbedrag naar een doel helpt het meest.',
  'Your goals need {{value}} more a month 🎯': 'Je doelen hebben {{value}} per maand meer nodig 🎯',
  'That is on top of what you had left over lately. Move a target date, lower a target, or free up money each month.':
    'Dat komt boven op wat je de laatste tijd overhield. Verzet een einddatum, verlaag een doelbedrag, of maak elke maand geld vrij.',
  '{{value}} is left over before payday 💸': 'Je houdt {{value}} over tot je betaaldag 💸',
  'Until your next income your balance stays that far above your buffer. Moved to savings now, it does not disappear into next month.':
    'Tot je volgende inkomen blijft je saldo zo ver boven je buffer. Zet je het nu op je spaarrekening, dan verdwijnt het niet in de volgende maand.',
  'Your round-ups last month: {{value}} 🪙': 'Je afrondingen van vorige maand: {{value}} 🪙',
  'That is every everyday payment rounded up to the next euro. Small enough not to miss, and it adds up over a year.':
    'Dat is elke dagelijkse betaling afgerond naar de volgende hele euro. Klein genoeg om niet te missen, en over een jaar telt het op.',
  'You are heading {{value}} below zero ⚠️': 'Je komt straks {{value}} onder nul ⚠️',
  'That is where your balance goes in the next 30 days if nothing changes. These are the ways to prevent it, the cheapest first.':
    'Daar gaat je saldo in de komende 30 dagen naartoe als er niets verandert. Zo kun je het voorkomen, de goedkoopste manier eerst.',
  'A budget is going faster than the month 🧺': 'Een budget gaat sneller op dan de maand 🧺',
  'At this pace it is used up before your next income. The amount per week shows what keeps it within the budget.':
    'In dit tempo is het op vóór je volgende inkomen. Het bedrag per week laat zien waarmee je binnen het budget blijft.',

  // ---- connections.ts
  '{{name}}: permission to read it {{when}} 🔑': '{{name}}: de toestemming om mee te lezen {{when}} 🔑',
  'It {{valid}} until {{date}}. Without it the balance and transactions of this account no longer come in. Renewing takes a moment: Preferences, under Accounts.':
    'Die {{valid}} tot {{date}}. Zonder toestemming komen het saldo en de transacties van deze rekening niet meer binnen. Verlengen is zo gedaan: Voorkeuren, onder Rekeningen.',

  // ---- cover.ts
  '{{name}} is covered ✅': '{{name}} is aangevuld ✅',
  '{{amount}} is due on {{date}} and {{account}} would have been {{short}} short. The bank was asked to move {{short}} from {{from_account}}, so the payment can go through. Nothing else to do.':
    '{{amount}} wordt op {{date}} afgeschreven en op {{account}} zou {{short}} te weinig staan. De bank is gevraagd {{short}} over te boeken van {{from_account}}, zodat de betaling kan doorgaan. Je hoeft verder niets te doen.',
  '{{name}} does not fit your balance ⚠️': '{{name}} past niet binnen je saldo ⚠️',
  '{{amount}} is due on {{date}}; {{account}} will be {{short}} short. {{why}}':
    '{{amount}} wordt op {{date}} afgeschreven; op {{account}} staat dan {{short}} te weinig. {{why}}',

  // ---- finmonth.ts
  'Your income pattern changed 🗓️': 'Je inkomenspatroon is veranderd 🗓️',

  // ---- insurance.ts
  '{{detail}} You can switch health insurer until 31 December.':
    '{{detail}} Je kunt tot en met 31 december overstappen naar een andere zorgverzekeraar.',
  '{{name}} renews on {{date_text}} 🛡️': '{{name}} wordt op {{date_text}} verlengd 🛡️',
  "Still the cover you want? Your policy terms say how to change or cancel it. After the first year, most insurance can be cancelled at any time with a month's notice.":
    'Is dit nog de dekking die je wilt? In je polisvoorwaarden staat hoe je hem aanpast of opzegt. Na het eerste jaar kun je de meeste verzekeringen op elk moment opzeggen, met een maand opzegtermijn.',

  // ---- investments.ts
  'What is {{name}} worth now? 📈': 'Wat is {{name}} nu waard? 📈',
  "You entered {{value}} on {{value_on}}, {{months}} months ago. Look it up in your provider's app and update it, so your picture stays right.":
    'Je vulde op {{value_on}} {{value}} in, {{months}} maanden geleden. Zoek het op in de app van je aanbieder en werk het bij, dan blijft je totaalbeeld kloppen.',
  'Note what {{name}} was worth on 1 January 🗓️': 'Noteer wat {{name}} op 1 januari waard was 🗓️',
  "Your tax return asks what your investments were worth on 1 January. Look it up in your provider's app and add it to the plan, with that date.":
    'In je belastingaangifte vul je in wat je beleggingen op 1 januari waard waren. Zoek het op in de app van je aanbieder en voeg het toe aan het plan, met die datum.',

  // ---- investroom.ts
  'You could start investing 📈': 'Je zou kunnen beginnen met beleggen 📈',
  'Your savings are {{savings}}. Keeping {{buffer}} for setbacks (three months of spending) and {{goals}} for your goals, {{room}} is left that you may not need for years. Money like that can grow in an index fund. It is your choice: the app only does the sums.':
    'Je hebt {{savings}} aan spaargeld. Houd je {{buffer}} achter de hand voor tegenvallers (drie maanden uitgaven) en {{goals}} voor je doelen, dan blijft er {{room}} over dat je misschien jaren niet nodig hebt. Zulk geld kan groeien in een indexfonds. De keuze is aan jou: de app rekent het alleen voor.',

  // ---- loans.ts
  'Your last payment to {{name}} 🎉': 'Je laatste betaling aan {{name}} 🎉',
  'On {{date_text}} you pay {{amount_text}} for the last time, by the balance you filled in. Check with your lender that nothing is left; after that the payment stops in your outlook.':
    'Op {{date_text}} betaal je voor het laatst {{amount_text}}, volgens het saldo dat je hebt ingevuld. Vraag bij je kredietverstrekker na of er niets meer openstaat; daarna stopt de betaling in je vooruitblik.',

  // ---- products.ts
  'Your fixed rate ends on {{date}} 🏠': 'Je rentevaste periode eindigt op {{date}} 🏠',
  'At {{new_rate}} your payment would be about {{new_payment}}: {{change}} a month. Your outlook already counts with it. Ask your lender for their offer in time and compare it with others.':
    'Tegen {{new_rate}} wordt je maandbedrag ongeveer {{new_payment}}: {{change}} per maand. Je vooruitblik rekent er al mee. Vraag je geldverstrekker op tijd om een aanbod en vergelijk het met andere.',
  'Your mortgage of {{amount}} is due on {{date}} 🏠': 'Je hypotheek van {{amount}} loopt af op {{date}} 🏠',
  'It is interest only, so the whole loan must be repaid at once {{when}}. {{advice}}':
    'Hij is aflossingsvrij, dus de hele lening moet {{when}} in één keer worden afgelost. {{advice}}',
  'On {{date}} the blocked savings are expected to hold {{projected}}. {{verdict}}':
    'Op {{date}} staat er naar verwachting {{projected}} op de geblokkeerde spaarrekening. {{verdict}}',
  'What do you still owe {{name}}? 🧾': 'Wat moet je {{name}} nog betalen? 🧾',
  '{{amount}} goes to {{name}} {{rhythm_text}}. {{ask_text}} The app then shows what is left after each payment, how much of it is interest, and when you make the last one.':
    'Er gaat {{rhythm_text}} {{amount}} naar {{name}}. {{ask_text}} De app laat dan zien wat er na elke betaling overblijft, hoeveel daarvan rente is en wanneer je de laatste betaalt.',

  // ---- requestlinks.ts
  'Pay back {{name}}? 🔔': '{{name}} terugbetalen? 🔔',
  '{{amount}} for {{what}} {{when}}. Pay → Asked of you fills in the payment for you.':
    '{{amount}} voor {{what}} {{when}}. Bij Betalen → Van jou gevraagd staat de betaling al voor je klaar.',

  // ---- scheduled.ts
  'Tomorrow {{amount}} to {{name}} does not fit ⚠️': 'Morgen past {{amount}} naar {{name}} niet ⚠️',
  '{{account}} has {{balance}}: {{short}} short. Add money to it, or change the date or pause the payment under Pay → Scheduled.':
    'Op {{account}} staat {{balance}}: {{short}} te weinig. Zet er geld bij, of verzet of pauzeer de betaling bij Betalen → Gepland.',
  '{{amount}} to {{name}} paid as planned ✅': '{{amount}} naar {{name}} betaald zoals gepland ✅',
  'From {{account}}. {{next}}': 'Van {{account}}. {{next}}',
  'Scheduled {{amount}} to {{name}} did not go through ⚠️': 'Geplande {{amount}} naar {{name}} is niet gelukt ⚠️',
  '{{reason}} Nothing was moved and this date is skipped. {{next}} Make this one yourself under Pay if it is still needed.':
    '{{reason}} Er is niets overgeboekt en deze datum wordt overgeslagen. {{next}} Doe deze betaling zelf bij Betalen als hij nog nodig is.',

  // ---- shares.ts
  '{{name}} has not paid you back yet 🔔': '{{name}} heeft je nog niet terugbetaald 🔔',
  '{{amount}} for {{what}} {{when}}. {{advice}}': '{{amount}} voor {{what}} {{when}}. {{advice}}',
  '{{name}} paid you back {{amount}} ✅': '{{name}} heeft je {{amount}} terugbetaald ✅',
  'For {{what}}. {{left}}': 'Voor {{what}}. {{left}}',

  // ---- transfers.ts
  "Your transfer of {{amount}} didn't go through ⚠️": 'Je overboeking van {{amount}} is niet gelukt ⚠️',
  '{{reason}} Nothing was moved. Try again, or make the transfer yourself.':
    '{{reason}} Er is niets overgeboekt. Probeer het opnieuw, of boek het zelf over.',
  'Your transfer of {{amount}} takes longer than usual ⏳': 'Je overboeking van {{amount}} duurt langer dan normaal ⏳',
  "The bank has not carried it out yet and we are looking into it. You don't need to do anything: you'll hear from us when it goes through or doesn't.":
    'De bank heeft hem nog niet uitgevoerd en we zoeken het uit. Je hoeft niets te doen: je hoort van ons zodra hij is gelukt of niet.',
  'Your trial of {{name}} ends {{when}} ⏳': 'Je proefperiode van {{name}} eindigt {{when}} ⏳',
  'After that it costs {{price}}. Not for you? Cancel it before {{date}}: Recurring shows how.':
    'Daarna kost het {{price}}. Niets voor jou? Zeg het op vóór {{date}}: bij Terugkerend zie je hoe.',
  '{{name}} still collected {{amount}} 🧐': '{{name}} heeft toch {{amount}} afgeschreven 🧐',
  'You marked it as cancelled on {{cancelled}}, and it was collected again on {{date}}. Ask them for the confirmation of your cancellation; a direct debit can be reversed at your bank within 8 weeks.':
    'Je gaf op {{cancelled}} aan dat je het had opgezegd, en op {{date}} is er weer afgeschreven. Vraag ze om de bevestiging van je opzegging; een automatische incasso kun je binnen 8 weken bij je bank terugboeken.',
  'See your subscriptions': 'Bekijk je abonnementen',
  'See the payments': 'Bekijk de betalingen',
  tomorrow: 'morgen',
  'in {n} days': 'over {n} dagen',
  '{amount} a year': '{amount} per jaar',
  '{amount} a month, {year} a year': '{amount} per maand, {year} per jaar',
  'Cancel in your account on their site or in their app, usually under Account, Membership or Subscription.':
    'Zeg op in je account op hun site of in hun app, meestal onder Account, Lidmaatschap of Abonnement.',
  'Signed up through the App Store or Google Play? Then cancel it there, under Subscriptions.':
    'Afgesloten via de App Store of Google Play? Zeg het dan daar op, onder Abonnementen.',
  'It usually keeps working until the end of the period you paid for.':
    'Meestal blijft het werken tot het einde van de periode waarvoor je hebt betaald.',
  'Look up the end date of your contract. After the first term you can cancel on any day, with at most one month of notice.':
    'Zoek de einddatum van je contract op. Na de eerste looptijd kun je elke dag opzeggen, met een opzegtermijn van hooguit een maand.',
  'Moving to another provider? The new one cancels the old one for you, and you keep your number.':
    'Stap je over naar een andere aanbieder? De nieuwe zegt de oude voor je op, en je houdt je nummer.',
  'Otherwise cancel in your account on their site or by phone, and ask for a confirmation by e-mail.':
    'Zeg anders op in je account op hun site of telefonisch, en vraag om een bevestiging per e-mail.',
  'Check the term you signed up for: a first year usually has to be finished. After that you can cancel in any month, with at most one month of notice.':
    'Kijk voor welke looptijd je hebt getekend: een eerste jaar moet je meestal afmaken. Daarna kun je elke maand opzeggen, met een opzegtermijn van hooguit een maand.',
  'Cancel the way you signed up (online if you signed up online) and keep the confirmation.':
    'Zeg op zoals je het hebt afgesloten (online als je het online afsloot) en bewaar de bevestiging.',
  'Stopping the direct debit at your bank does not end the contract: cancel with the company first.':
    'De automatische incasso stoppen bij je bank beëindigt het contract niet: zeg eerst op bij het bedrijf.',
  'Then mark it as cancelled here: the app tells you when it is collected again all the same.':
    'Geef het daarna hier aan als opgezegd: de app laat het je weten als er toch weer wordt afgeschreven.',
  'A trial that already ended cannot be added': 'Een proefperiode die al voorbij is, kun je niet toevoegen',
};
