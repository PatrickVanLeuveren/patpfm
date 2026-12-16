/** Money moving and products: payments, transfers, requests, mortgage, loans, insurance, investments. */
export const money: Record<string, string> = {
  // ---- Paying and the address book (payments.ts, routes/payments.ts)
  'Fill in the account number (IBAN)': 'Vul het rekeningnummer (IBAN) in',
  'An IBAN starts with two letters and two digits, for example NL91 ABNA 0417 1643 00':
    'Een IBAN begint met twee letters en twee cijfers, bijvoorbeeld NL91 ABNA 0417 1643 00',
  'An IBAN from {country} has {want} characters; this one has {has}':
    'Een IBAN uit {country} heeft {want} tekens; dit heeft er {has}',
  'This account number is not right: one of the characters is probably mistyped':
    'Dit rekeningnummer klopt niet: waarschijnlijk is er een teken verkeerd getypt',
  'a person': 'een persoon',
  'a club': 'een vereniging',
  'a company': 'een bedrijf',
  'Choose the account to pay from': 'Kies de rekening waarvan je betaalt',
  'A credit card cannot be used to transfer money': 'Met een creditcard kun je geen geld overboeken',
  'Fill in an amount above zero': 'Vul een bedrag boven nul in',
  'One transfer can be at most {amount}': 'Eén overboeking kan maximaal {amount} zijn',
  'The description can be 140 characters at most': 'De omschrijving mag maximaal 140 tekens lang zijn',
  'Choose one of your accounts to transfer to': 'Kies een van je rekeningen om naar over te boeken',
  'Choose another account than the one you pay from': 'Kies een andere rekening dan die waarvan je betaalt',
  'That payee is no longer in your list': 'Die ontvanger staat niet meer in je adresboek',
  'Fill in the name of who you pay': 'Vul de naam in van wie je betaalt',
  'A name can be 70 characters at most': 'Een naam mag maximaal 70 tekens lang zijn',
  'That is the account you pay from': 'Dat is de rekening waarvan je betaalt',
  '{account} is a savings account: it can only transfer to your own accounts':
    '{account} is een spaarrekening: je kunt er alleen mee overboeken naar je eigen rekeningen',
  'That is more than the {balance} in {account}. The bank will probably refuse it.':
    'Dat is meer dan de {balance} op {account}. De bank weigert het waarschijnlijk.',
  'After this your free to spend is {amount} until {date}: less than you need for what is still coming.':
    'Hierna is je vrij te besteden {amount} tot {date}: minder dan je nodig hebt voor wat er nog komt.',
  'You sent {amount} to this account in the last 24 hours as well. Is this a second payment?':
    'Je hebt in de afgelopen 24 uur ook al {amount} naar deze rekening overgemaakt. Is dit een tweede betaling?',
  'There was not enough money in {account}.': 'Er stond niet genoeg geld op {account}.',
  'Payment to {name}': 'Betaling aan {name}',
  'Transfer between your accounts': 'Overboeking tussen je rekeningen',
  'The bank knows this account as "{holder}". Use that name, or confirm that you still want to pay.':
    'De bank kent deze rekening als "{holder}". Gebruik die naam, of bevestig dat je toch wilt betalen.',
  'The name does not match this account. Check both, or confirm that you still want to pay.':
    'De naam past niet bij deze rekening. Controleer beide, of bevestig dat je toch wilt betalen.',
  'Send a key for this order (a uuid), so sending it twice asks the bank once':
    'Stuur een sleutel voor deze opdracht mee (een uuid), zodat twee keer versturen de bank één keer vraagt',
  'Too many wrong passwords. Try again in 15 minutes.':
    'Te vaak een verkeerd wachtwoord. Probeer het over 15 minuten opnieuw.',
  'That is not your password': 'Dat is niet je wachtwoord',
  'This order was scheduled already': 'Deze opdracht is al ingepland',
  'This order was sent already': 'Deze opdracht is al verstuurd',
  'Fill in the name': 'Vul de naam in',
  'Fill in a name of at most 70 characters': 'Vul een naam in van maximaal 70 tekens',
  'This account number is in your list already': 'Dit rekeningnummer staat al in je adresboek',

  // ---- Transfers the app asks the bank for (transfers.ts, routes/transfers.ts)
  'Choose two of your own accounts': 'Kies twee van je eigen rekeningen',
  'Add a savings account under Admin first: that is where the money goes':
    'Voeg eerst een spaarrekening toe onder Beheer: daar gaat het geld naartoe',
  'There is nothing to move': 'Er valt niets over te boeken',
  'A transfer for this payday is already under way': 'Er loopt al een overboeking voor deze betaaldag',
  Transfer: 'Overboeking',
  'The bank did not answer within {days} days.': 'De bank heeft niet binnen {days} dagen gereageerd.',
  'The bank refused it.': 'De bank heeft het geweigerd.',
  'Something went wrong at the bank.': 'Er ging iets mis bij de bank.',
  'Try again': 'Probeer opnieuw',
  'Send {"records": [...]} with 1 to 5000 records': 'Stuur {"records": [...]} met 1 tot 5000 records',
  'Only an administrator can see the outgoing events': 'Alleen een beheerder kan de uitgaande events zien',
  'Only an administrator can run the relay': 'Alleen een beheerder kan de relay starten',

  // ---- Scheduled payments (scheduled.ts, routes/scheduled.ts)
  'Choose the date to pay on': 'Kies de datum waarop je wilt betalen',
  'The date to pay on cannot be in the past': 'De datum waarop je betaalt kan niet in het verleden liggen',
  'You can schedule at most a year ahead': 'Je kunt maximaal een jaar vooruit plannen',
  'How often is one of: once, {list}': 'Hoe vaak is een van: once, {list}',
  'Choose a valid last date': 'Kies een geldige laatste datum',
  'The last date cannot be before the first': 'De laatste datum kan niet voor de eerste liggen',
  'Add {amount}': 'Stort {amount} bij',
  'For {name} tomorrow': 'Voor {name} morgen',
  'Pause or move it': 'Pauzeer of verzet',
  'The next one is on {date}.': 'De volgende is op {date}.',
  'That was the last one.': 'Dat was de laatste.',
  'Pay it now': 'Betaal nu',
  'This payment order is at your bank: change it there': 'Deze betaalopdracht staat bij je bank: wijzig hem daar',
  'A new amount for someone else is confirmed with your password':
    'Een nieuw bedrag voor iemand anders bevestig je met je wachtwoord',
  'Choose a date from today until a year ahead': 'Kies een datum vanaf vandaag tot een jaar vooruit',
  'That date was carried out already': 'Die datum is al uitgevoerd',
  'The last date cannot be before the next one': 'De laatste datum kan niet voor de volgende liggen',
  'Its last date passed while it was paused. Cancel it, or set a later last date.':
    'De laatste datum is voorbijgegaan terwijl de betaling gepauzeerd was. Annuleer de betaling, of kies een latere laatste datum.',
  'This payment order is at your bank: cancel it there': 'Deze betaalopdracht staat bij je bank: annuleer hem daar',

  // ---- Split payments: what others owe you (shares.ts, routes/shares.ts)
  'Add at least one person who pays you back': 'Voeg minstens één persoon toe die je terugbetaalt',
  'At most {n} people': 'Maximaal {n} personen',
  'Person {n}: give a name of at most 60 characters': 'Persoon {n}: geef een naam van maximaal 60 tekens',
  '{name}: the amount must be more than €0': '{name}: het bedrag moet meer dan € 0 zijn',
  '{name}: {problem}': '{name}: {problem}',
  'Together that is {sum}, more than the {room} that can be shared':
    'Samen is dat {sum}, meer dan de {room} die je kunt delen',
  'Expected back by must be a date from today up to half a year ahead':
    'Terugverwacht op moet een datum zijn vanaf vandaag tot een half jaar vooruit',
  'was expected today': 'werd vandaag verwacht',
  'was expected yesterday': 'werd gisteren verwacht',
  'was expected {n} days ago': 'werd {n} dagen geleden verwacht',
  'is still open after {n} days': 'staat na {n} dagen nog open',
  'Send them a reminder: Pay → Owed to you writes the text for you.':
    'Stuur een herinnering: Betalen → Nog te krijgen schrijft de tekst voor je.',
  'Send one more reminder, or let it go if it will not come; then it counts as your own spending.':
    'Stuur nog één herinnering, of laat het zitten als het niet meer komt; dan telt het als je eigen uitgave.',
  'Still to come: {amount} from {n} person.': 'Nog te krijgen: {amount} van {n} persoon.',
  'Still to come: {amount} from {n} people.': 'Nog te krijgen: {amount} van {n} personen.',
  'Everyone has paid you back.': 'Iedereen heeft je terugbetaald.',
  'Unknown transaction': 'Onbekende transactie',
  'Only a payment you made can be split': 'Je kunt alleen een betaling delen die je zelf hebt gedaan',
  'Nothing to remove': 'Niets om te verwijderen',
  'Unknown payment request': 'Onbekend betaalverzoek',
  'status must be paid, forgiven or open': 'status moet paid, forgiven of open zijn',
  'Send status and/or expectedOn': 'Stuur status en/of expectedOn',
  'That is not an incoming payment that is still free to link':
    'Dat is geen inkomende betaling die je nog kunt koppelen',
  'Part of this payment is divided over categories: the shares are more than what is left. Change that first.':
    'Een deel van deze betaling is verdeeld over categorieën: de delen zijn samen meer dan wat er over is. Pas dat eerst aan.',

  // ---- Payment requests by link, and the public page (requestlinks.ts, routes/requestlinks.ts)
  'is due today': 'moet vandaag betaald zijn',
  'was due yesterday': 'had gisteren betaald moeten zijn',
  'was due {n} days ago': 'had {n} dagen geleden betaald moeten zijn',
  'Pay it': 'Betaal',
  'Share of {what}': 'Aandeel in {what}',
  '{name} removed the request': '{name} heeft het verzoek verwijderd',
  '{name} withdrew the request': '{name} heeft het verzoek ingetrokken',
  '{name} marked it as paid': '{name} heeft het als betaald gemarkeerd',
  '{name} let it go': '{name} heeft het laten zitten',
  'Payment request': 'Betaalverzoek',
  'Not allowed': 'Niet toegestaan',
  'This is your own request: it is not added to your app.':
    'Dit is je eigen verzoek: het wordt niet aan je app toegevoegd.',
  'This is your own request. Send the link to the person you asked; they see this page without your notes or anything else from your app.':
    'Dit is je eigen verzoek. Stuur de link naar degene die je het hebt gevraagd; die ziet deze pagina zonder je notities of iets anders uit je app.',
  'It is in your app, under Pay → Asked of you.': 'Het staat in je app, onder Betalen → Van jou gevraagd.',
  'Open it': 'Openen',
  'You muted requests from {name}, so adding it is not offered. You can unmute them under Pay → Asked of you.':
    'Je hebt verzoeken van {name} gedempt, dus je kunt dit verzoek niet toevoegen. Dempen opheffen kan onder Betalen → Van jou gevraagd.',
  'Let {name} see that it is in my app': 'Laat {name} zien dat het in mijn app staat',
  'Add to my app': 'Toevoegen aan mijn app',
  'Your outlook then counts with it, you get a reminder on the day, and Pay fills in the payment. Nothing else about you is shared.':
    'Je vooruitblik houdt er dan rekening mee, je krijgt op de dag zelf een herinnering, en Betalen vult de betaling voor je in. Verder wordt er niets over jou gedeeld.',
  'Do you use this app yourself? <a>Sign in</a> to add it to yours, with a reminder.':
    'Gebruik je deze app zelf ook? <a>Log in</a> om het aan je eigen app toe te voegen, met een herinnering.',
  '{name} asks you to pay back {amount}': '{name} vraagt je om {amount} terug te betalen',
  'Your share of {what}, paid on {date}.': 'Jouw aandeel in {what}, betaald op {date}.',
  'By {date}, please.': 'Graag uiterlijk {date}.',
  'It was due on {date}.': 'Het had op {date} betaald moeten zijn.',
  Amount: 'Bedrag',
  To: 'Naar',
  Account: 'Rekening',
  Description: 'Omschrijving',
  'Pay from your own bank app. This page takes no payments, and opening it tells {name} nothing.':
    'Betaal vanuit je eigen bankapp. Op deze pagina kun je niet betalen, en {name} ziet niet dat je hem hebt geopend.',
  'This link does not work': 'Deze link werkt niet',
  'It may be incomplete. Ask the person who sent it for the link again.':
    'Misschien is hij niet compleet. Vraag de afzender om de link opnieuw te sturen.',
  'This request is no longer open': 'Dit verzoek staat niet meer open',
  'It was paid, withdrawn or let go. Nothing more to do.':
    'Het is betaald, ingetrokken of losgelaten. Je hoeft niets meer te doen.',
  'Your name on the request must be 1 to 60 characters': 'Je naam op het verzoek moet 1 tot 60 tekens lang zijn',
  'This share is settled: there is nothing to ask': 'Dit deel is al afgehandeld: er valt niets te vragen',
  'The account the payment came from has no account number to pay back to':
    'De rekening waarvan de betaling kwam heeft geen rekeningnummer om naar terug te betalen',
  'No open link': 'Geen open link',
  'Unknown request': 'Onbekend verzoek',
  'status must be paid, dismissed or open': 'status moet paid, dismissed of open zijn',
  'tellSender must be true or false': 'tellSender moet true of false zijn',
  'Send status and/or tellSender': 'Stuur status en/of tellSender',
  'The person who sent it is no longer known': 'De afzender is niet meer bekend',
  'Unknown person': 'Onbekende persoon',
  'Not muted': 'Niet gedempt',

  // ---- Receipts (receipts.ts)
  'Send the photo as a picture (JPEG, PNG or WebP)': 'Stuur de foto als afbeelding (JPEG, PNG of WebP)',
  'The photo is too large: at most {kb} KB': 'De foto is te groot: maximaal {kb} kB',
  'That is not a photo the app can keep: use JPEG, PNG or WebP':
    'Deze foto kan de app niet bewaren: gebruik JPEG, PNG of WebP',

  // ---- What a product does to a payment, in the outlook (products.ts, routes/products.ts)
  'the new premium from your insurer': 'de nieuwe premie van je verzekeraar',
  'at {rate} after the fixed rate ends, an estimate': 'tegen {rate} na de rentevaste periode, een schatting',
  'the mortgage is paid off': 'de hypotheek is afgelost',
  'linear: a little less interest every month': 'lineair: elke maand iets minder rente',
  'the whole loan of {amount} is due at once': 'de hele lening van {amount} moet in één keer worden afgelost',
  'the mortgage is repaid': 'de hypotheek is terugbetaald',
  'the savings paid off the loan: the {deposit} deposit and {interest} interest stop':
    'het spaargeld heeft de lening afgelost: de inleg van {deposit} en de rente van {interest} stoppen',
  'the savings paid off {paid}: the {deposit} deposit stops and the interest drops by {less} to {after} on the {left} left':
    'het spaargeld heeft {paid} afgelost: de inleg van {deposit} stopt en de rente daalt met {less} naar {after} over de {left} die overblijft',
  'simulated: your extra repayment as processed by your lender':
    'gesimuleerd: je extra aflossing zoals je geldverstrekker die verwerkt',
  'your new rate contract: {rate} fixed for {years} years': 'je nieuwe rentecontract: {rate} vast voor {years} jaar',
  'Your mortgage': 'Je hypotheek',
  'in less than three months': 'binnen drie maanden',
  'within a year': 'binnen een jaar',
  'within two years': 'binnen twee jaar',
  'Make sure the money or a new mortgage is arranged; your outlook counts with the full amount.':
    'Zorg dat het geld of een nieuwe hypotheek geregeld is; je vooruitblik rekent met het volledige bedrag.',
  'Ask your lender in time about a new mortgage, or set aside about {amount} a month.':
    'Vraag je geldverstrekker op tijd naar een nieuwe hypotheek, of zet ongeveer {amount} per maand opzij.',
  'It started in 2013 or later, so it is not a KEW, SEW or BEW: the savings count in box 3.':
    'De start was in 2013 of later, dus het is geen KEW, SEW of BEW: het spaargeld telt mee in box 3.',
  'Tax: the payout stays within the exemption of {amount}, so no income tax, as long as the premiums were paid every year within the 1:10 band.':
    'Belasting: de uitkering blijft binnen de vrijstelling van {amount}, dus geen inkomstenbelasting, zolang de premies elk jaar zijn betaald binnen de bandbreedte van 1:10.',
  "Tax: about {amount} of accrued interest is above the exemption and is taxed in box 1; your provider's statement gives the exact figures.":
    'Belasting: ongeveer {amount} aan opgebouwde rente valt boven de vrijstelling en wordt belast in box 1; de opgave van je aanbieder geeft de precieze bedragen.',
  'Tax: the payout is more than the exemption of {amount}; fill in the premiums paid to see what is taxed.':
    'Belasting: de uitkering is hoger dan de vrijstelling van {amount}; vul de betaalde premies in om te zien wat er wordt belast.',
  'Your mortgage savings fall {amount} short': 'Je hypotheekspaargeld komt {amount} tekort',
  'Your savings will pay off your mortgage': 'Je spaargeld lost je hypotheek af',
  'That is {short} less than the target of {target}, so {left} of the loan stays. Ask your lender in time: a higher deposit (about {deposit} a month) or keeping the rest as a loan.':
    'Dat is {short} minder dan het doelbedrag van {target}, dus {left} van de lening blijft staan. Vraag het je geldverstrekker op tijd: een hogere inleg (ongeveer {deposit} per maand) of de rest als lening houden.',
  'That is {short} less than the target of {target}. Ask your lender in time: a higher deposit (about {deposit} a month) or keeping the rest as a loan.':
    'Dat is {short} minder dan het doelbedrag van {target}. Vraag het je geldverstrekker op tijd: een hogere inleg (ongeveer {deposit} per maand) of de rest als lening houden.',
  'Enough for the target of {target}: the loan goes down to {left}. Your outlook already counts with it.':
    'Genoeg voor het doelbedrag van {target}: de lening daalt naar {left}. Je vooruitblik houdt er al rekening mee.',
  'Enough for the target of {target}: the loan is paid off and the monthly payment stops. Your outlook already counts with it.':
    'Genoeg voor het doelbedrag van {target}: de lening is afgelost en het maandbedrag stopt. Je vooruitblik houdt er al rekening mee.',
  Mortgage: 'Hypotheek',
  'Paid off by savings': 'Afgelost met spaargeld',
  'Loan paid off': 'Lening afgelost',
  'Mortgage paid off': 'Hypotheek afgelost',
  'Savings pay off −{amount}/mo': 'Spaargeld lost af −{amount}/mnd',
  'Loan due {amount}': 'Lening aflossen {amount}',
  'New premium {change}/mo': 'Nieuwe premie {change}/mnd',
  'Rate ends {change}/mo': 'Rentevaste periode eindigt {change}/mnd',
  'every week': 'elke week',
  'every four weeks': 'elke vier weken',
  'every month': 'elke maand',
  'every quarter': 'elk kwartaal',
  'every half year': 'elk half jaar',
  'every year': 'elk jaar',
  'your lender': 'je geldverstrekker',
  regularly: 'regelmatig',
  'The figures shown for it are an example: fill in what is still to repay and the interest rate from your statement.':
    'De cijfers die je erbij ziet zijn een voorbeeld: vul in wat je nog moet aflossen en het rentepercentage van je overzicht.',
  'If it is a debt you are paying off, fill in what is still to repay and the interest rate from your statement.':
    'Is het een schuld die je aflost? Vul dan in wat je nog moet aflossen en het rentepercentage van je overzicht.',
  'Unknown pattern': 'Onbekend patroon',
  'kind must be mortgage, investment, insurance or loan': 'kind moet mortgage, investment, insurance of loan zijn',
  'A repayment is money going out': 'Een aflossing is geld dat eraf gaat',
  'An insurance premium is money going out': 'Een verzekeringspremie is geld dat eraf gaat',
  'An investment plan is money going out to the provider': 'Een beleggingsplan is geld dat eraf gaat naar de aanbieder',
  'A mortgage is a monthly payment going out': 'Een hypotheek is een betaling die elke maand eraf gaat',
  'on must be true or false': 'on moet true of false zijn',
  'mode must be payment or term': 'mode moet payment of term zijn',
  'No mortgage on this pattern': 'Bij dit patroon hoort geen hypotheek',

  // ---- Mortgage (mortgage.ts, mortgagebook.ts, ratebreak.ts, kew.ts and their routes)
  'Still to repay must be more than €0': 'Nog af te lossen moet meer dan € 0 zijn',
  'The interest rate must be between 0 and 15%': 'Het rentepercentage moet tussen 0 en 15% liggen',
  'Rate fixed until must be a date within 30 years': 'Rente vast tot moet een datum binnen 30 jaar zijn',
  'The home value must be more than €0': 'De woningwaarde moet meer dan € 0 zijn',
  'The rate after that must be between 0 and 15%': 'De rente daarna moet tussen 0 en 15% liggen',
  'How it is repaid must be annuity, linear, interest_only or savings':
    'Hoe je aflost moet annuity, linear, interest_only of savings zijn',
  'Repaid at once on must be a date within 40 years from today, or empty':
    'In één keer aflossen op moet een datum binnen 40 jaar vanaf vandaag zijn, of leeg',
  'The savings now must be €0 or more': 'Het spaargeld nu moet € 0 of meer zijn',
  'The savings rate must be between 0 and 15%': 'De spaarrente moet tussen 0 en 15% liggen',
  'The target amount must be more than €0': 'Het doelbedrag moet meer dan € 0 zijn',
  'The savings now are more than the target: the loan would be paid off already':
    'Het spaargeld nu is meer dan het doelbedrag: de lening zou al afgelost zijn',
  'The target date must be a date within 30 years from today':
    'De doeldatum moet een datum binnen 30 jaar vanaf vandaag zijn',
  'Our home': 'Ons huis',
  'The name must be 1 to 60 characters': 'De naam moet 1 tot 60 tekens lang zijn',
  'The value must be more than €0': 'De waarde moet meer dan € 0 zijn',
  'Valued on must be a date in the last 30 years, not after today':
    'Gewaardeerd op moet een datum in de afgelopen 30 jaar zijn, niet na vandaag',
  'How it was valued must be appraisal, woz or own_estimate':
    'Hoe de waarde is bepaald moet appraisal, woz of own_estimate zijn',
  'The WOZ value must be more than €0, or empty': 'De WOZ-waarde moet meer dan € 0 zijn, of leeg',
  'The WOZ year must be between 2000 and {year}': 'Het WOZ-jaar moet tussen 2000 en {year} liggen',
  'NHG must be true or false': 'NHG moet true of false zijn',
  'The energy label must be one of A++++ to G, or empty': 'Het energielabel moet A++++ tot en met G zijn, of leeg',
  'The year built must be between 1200 and {year}': 'Het bouwjaar moet tussen 1200 en {year} liggen',
  'No mortgage on this part': 'Bij dit leningdeel hoort geen hypotheek',
  'With a savings mortgage your lender puts extra money in the blocked savings, by its own rules: ask your lender.':
    'Bij een spaarhypotheek zet je geldverstrekker extra geld op de geblokkeerde spaarrekening, volgens zijn eigen regels: vraag het je geldverstrekker.',
  'This part has no next payment to work from': 'Dit leningdeel heeft geen volgende betaling om mee te rekenen',
  'This part is repaid': 'Dit leningdeel is afgelost',
  'The amount must be between €1 and what is still to repay ({euros} euros)':
    'Het bedrag moet tussen € 1 en wat je nog moet aflossen liggen ({euros} euro)',
  'Extra repayment {name}': 'Extra aflossing {name}',
  'Choose a loan part': 'Kies een leningdeel',
  'No home filled in': 'Er is geen woning ingevuld',
  'With a savings mortgage the savings rate changes with the loan rate: ask your lender what breaking the fixed rate does.':
    'Bij een spaarhypotheek verandert de spaarrente mee met de hypotheekrente: vraag je geldverstrekker wat het openbreken van de rentevaste periode betekent.',
  'Choose 5, 10, 15 or 20 years': 'Kies 5, 10, 15 of 20 jaar',
  'The rate must be between 0 and 15%': 'De rente moet tussen 0 en 15% liggen',
  'The new rate must be between 0 and 15%': 'De nieuwe rente moet tussen 0 en 15% liggen',
  'way must be pay or average': 'way moet pay of average zijn',
  'The penalty must be €0 or more, in cents': 'De boete moet € 0 of meer zijn, in centen',
  'No new rate contract recorded on this part': 'Bij dit leningdeel is geen nieuw rentecontract vastgelegd',
  'Pick KEW, SEW or BEW': 'Kies KEW, SEW of BEW',
  'Fill in the day it started, as on the policy or the account':
    'Vul de dag in waarop het is gestart, zoals op de polis of de rekening staat',
  'Premiums paid is an amount in whole cents': 'Betaalde premies is een bedrag in hele centen',
  'Exemption used before is an amount in whole cents, up to the exemption of {amount}':
    'Eerder gebruikte vrijstelling is een bedrag in hele centen, tot de vrijstelling van {amount}',
  'Started on {date}, before 2013': 'Gestart op {date}, vóór 2013',
  'Started on {date}: since 2013 no new {product} can be taken out, so this savings counts in box 3':
    'Gestart op {date}: sinds 2013 kun je geen nieuwe {product} meer afsluiten, dus dit spaargeld telt mee in box 3',
  'Premiums paid every year until the payout: {years} years in all. Your bank shows the deposit every month; the years before are on your yearly statement':
    'Elk jaar premie betaald tot de uitkering: {years} jaar in totaal. Je bank laat de inleg van elke maand zien; de jaren daarvoor staan op je jaaropgave',
  'Premiums paid every year until the payout: {years} years in all. Your bank shows no deposit now; the years before are on your yearly statement':
    'Elk jaar premie betaald tot de uitkering: {years} jaar in totaal. Je bank laat nu geen inleg zien; de jaren daarvoor staan op je jaaropgave',
  'The highest premium in a policy year at most 10 times the lowest. Now {amount} a year; your yearly statement shows the highest and the lowest':
    'De hoogste premie in een polisjaar is hooguit 10 keer de laagste. Nu {amount} per jaar; je jaaropgave laat de hoogste en de laagste zien',
  'The whole payout repays the mortgage (the projection is {amount} over the loan: the rounding of the deposit)':
    'De hele uitkering lost de hypotheek af (de prognose komt {amount} boven de lening uit: de afronding van de inleg)',
  'The whole payout repays the mortgage': 'De hele uitkering lost de hypotheek af',
  'The payout is {amount} more than the loan it repays: that part is paid out to you and the exemption does not cover it':
    'De uitkering is {amount} hoger dan de lening die ermee wordt afgelost: dat deel wordt aan jou uitbetaald en valt niet onder de vrijstelling',

  // ---- Loans and debts (loans.ts)
  'Pick what kind of debt it is: {list}': 'Kies wat voor schuld het is: {list}',
  'Fill in what is still to repay, in whole cents, up to €500,000':
    'Vul in wat je nog moet aflossen, in hele centen, tot € 500.000',
  'The interest rate is a percentage from 0 to 25': 'Het rentepercentage is een percentage van 0 tot 25',
  'The credit limit is an amount in whole cents, at least what is drawn':
    'De kredietlimiet is een bedrag in hele centen, minstens wat je hebt opgenomen',
  'DUO sets the amount from your income. What is left at the end of the repayment period, about {amount} now, is waived.':
    'DUO bepaalt het bedrag op basis van je inkomen. Wat er aan het einde van de aflosperiode over is, nu ongeveer {amount}, wordt kwijtgescholden.',
  'DUO sets the amount from your income, and you may pay less in a year your income is low. What is left at the end of the repayment period is waived.':
    'DUO bepaalt het bedrag op basis van je inkomen, en in een jaar met een laag inkomen mag je minder betalen. Wat er aan het einde van de aflosperiode over is, wordt kwijtgescholden.',
  'About {amount} would still be left after the last payment: check the end date or what is still to repay with who you borrowed from.':
    'Na de laatste betaling zou er nog ongeveer {amount} over zijn: controleer de einddatum of wat je nog moet aflossen bij degene van wie je hebt geleend.',
  'About {amount} would still be left after the last payment: check the end date or what is still to repay with your lender.':
    'Na de laatste betaling zou er nog ongeveer {amount} over zijn: controleer de einddatum of wat je nog moet aflossen bij je geldverstrekker.',
  'This repayment does not cover the interest, so the debt does not get smaller. Your lender can tell you what you need to pay.':
    'Deze aflossing dekt de rente niet, dus de schuld wordt niet kleiner. Je geldverstrekker kan je vertellen wat je moet betalen.',
  'With revolving credit, what you repay can be drawn again. A mortgage lender usually counts 2% of the limit a month as a cost, also when nothing is drawn.':
    'Bij een doorlopend krediet kun je wat je aflost opnieuw opnemen. Een hypotheekverstrekker rekent meestal 2% van de limiet per maand als last, ook als je niets hebt opgenomen.',
  'An energy-saving loan can usually be repaid early without a fee.':
    'Een energiebespaarlening kun je meestal zonder kosten vervroegd aflossen.',
  'Your loan': 'Je lening',
  'the last payment, what is left with its interest': 'de laatste betaling: wat er nog over is, met de rente',
  'the loan is paid off': 'de lening is afgelost',

  // ---- Insurance (insurance.ts)
  'Tick what it covers: {list}': 'Vink aan wat de verzekering dekt: {list}',
  'Fill in the day it renews, or leave it empty': 'Vul de dag in waarop de verzekering wordt verlengd, of laat leeg',
  'The deductible is an amount in whole cents, up to €10,000':
    'Het eigen risico is een bedrag in hele centen, tot € 10.000',
  'The new premium is an amount in whole cents, up to €10,000':
    'De nieuwe premie is een bedrag in hele centen, tot € 10.000',
  'Fill in from when the new premium applies': 'Vul in vanaf wanneer de nieuwe premie geldt',
  'The new premium applies within a year from today': 'De nieuwe premie gaat binnen een jaar vanaf vandaag in',
  'Your insurance': 'Je verzekering',
  '{name} costs {amount} from 1 January': '{name} kost {amount} vanaf 1 januari',
  'That is {change} a month; your outlook counts with it.':
    'Dat is {change} per maand; je vooruitblik houdt er rekening mee.',
  'What does {name} cost next year?': 'Wat kost {name} volgend jaar?',
  "Your insurer sends next year's premium in November. Fill it in on the pattern, so your outlook counts with it.":
    'Je verzekeraar stuurt in november de premie voor volgend jaar. Vul die in bij het patroon, dan houdt je vooruitblik er rekening mee.',

  // ---- Investments (investments.ts, portfolio.ts, routes/portfolio.ts)
  'Fill in what it is worth, in whole cents, from €0': 'Vul in wat het waard is, in hele centen, vanaf € 0',
  'Fill in the day you read the value': 'Vul de dag in waarop je de waarde hebt afgelezen',
  "The day you read the value can't be in the future":
    'De dag waarop je de waarde hebt afgelezen kan niet in de toekomst liggen',
  'Use a value of the last five years': 'Gebruik een waarde van de afgelopen vijf jaar',
  'Your investment plan': 'Je beleggingsplan',
  Shares: 'Aandelen',
  Bonds: 'Obligaties',
  Property: 'Vastgoed',
  'North America': 'Noord-Amerika',
  Europe: 'Europa',
  'Asia-Pacific': 'Azië-Pacific',
  'Emerging markets': 'Opkomende markten',
  'Choose one to six funds': 'Kies één tot zes fondsen',
  'Choose funds from the list': 'Kies fondsen uit de lijst',
  'Each fund once': 'Elk fonds één keer',
  'Each share is a whole percentage from 1 to 100': 'Elk aandeel is een heel percentage van 1 tot 100',
  'The shares must add up to 100%': 'De aandelen moeten samen 100% zijn',
  Other: 'Overig',
  'Investment plan': 'Beleggingsplan',
  'Unknown plan': 'Onbekend plan',
  'No investment plan on this pattern': 'Bij dit patroon hoort geen beleggingsplan',

  // ---- Covering a bill from another account (cover.ts, routes/cover.ts)
  'Covering bills from another account is switched off. Switch it on, on Home or under Preferences, or move the money yourself.':
    'Rekeningen aanvullen vanaf een andere rekening staat uit. Zet het aan, op Home of onder Voorkeuren, of boek het geld zelf over.',
  'No account is chosen to cover bills from. Choose one, on Home or under Preferences, or move the money yourself.':
    'Er is geen rekening gekozen om rekeningen mee aan te vullen. Kies er een, op Home of onder Voorkeuren, of boek het geld zelf over.',
  'The account that covers your bills does not hold enough either. Move money in, or ask to shift the payment.':
    'Op de rekening waarmee je rekeningen aanvult staat ook niet genoeg. Stort geld bij, of vraag of de betaling kan worden verschoven.',
  'The account that covers your bills is the one this payment is taken from. Choose another, on Home or under Preferences.':
    'De rekening waarmee je rekeningen aanvult is dezelfde als waar deze betaling vanaf gaat. Kies een andere, op Home of onder Voorkeuren.',
  'The bank did not carry out the transfer that was asked for. Move the money yourself to be on time.':
    'De bank heeft de gevraagde overboeking niet uitgevoerd. Boek het geld zelf over om op tijd te zijn.',
  'A payment': 'Een betaling',
  'Cover for {name}': 'Aanvulling voor {name}',
  'Choose an account': 'Kies een rekening',
  'Move {amount}': 'Boek {amount} over',
  'Choose {min} to {max} days': 'Kies {min} tot {max} dagen',
  'Say whether covering is on or off': 'Geef aan of aanvullen aan of uit staat',
  'Choose one of your accounts': 'Kies een van je rekeningen',
  'A credit card cannot cover a bill': 'Met een creditcard kun je geen rekening aanvullen',
  'Choose the account to cover bills from first': 'Kies eerst de rekening waarmee je rekeningen aanvult',

  // ---- Accounts at another bank (connections.ts, routes/connections.ts)
  'has ended': 'is verlopen',
  'ends tomorrow': 'verloopt morgen',
  'ends in {n} days': 'verloopt over {n} dagen',
  'was valid': 'was geldig',
  'is valid': 'is geldig',
  'Only an account at another bank is refreshed: an account held here is always up to date':
    'Alleen een rekening bij een andere bank wordt ververst: een rekening die je hier hebt is altijd bijgewerkt',
  'The permission to read this account has ended. Renew it first.':
    'De toestemming om deze rekening te lezen is verlopen. Verleng die eerst.',
  'Choose from your own accounts': 'Kies uit je eigen rekeningen',
  'No one here signs in with that name': 'Niemand logt hier in met die naam',
  'That is you: fill in the name of someone else': 'Dat ben je zelf: vul de naam van iemand anders in',
  'You already share with this person, or one of you has asked':
    'Je deelt al met deze persoon, of een van jullie heeft het al gevraagd',
  'month is the first day of a month, not after today': 'month is de eerste dag van een maand, niet na vandaag',
};
