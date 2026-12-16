/** Goals and what is on that page (goals.tsx, challenges.tsx, lifeevents.tsx, homebuy.tsx, budgets.tsx, afford.tsx, allowances.tsx, nextstep.tsx, monthstart.tsx). */
export const goals: Record<string, string> = {
  'Reached 🎉': 'Gehaald 🎉',
  'Ahead of schedule': 'Voor op schema',
  'On track': 'Op schema',
  'Behind schedule': 'Achter op schema',
  'Past the target date': 'Doeldatum voorbij',
  'Starts later': 'Begint later',
  'Change {name}': '{name} wijzigen',
  'New savings goal': 'Nieuw spaardoel',
  'e.g. Summer trip': 'bijv. Zomervakantie',
  '(optional)': '(optioneel)',
  None: 'Geen',
  'Target amount in €': 'Doelbedrag in €',
  'Saved so far in €': 'Al gespaard in €',
  'Start date': 'Startdatum',
  'Target date': 'Doeldatum',
  'Set aside each month in €': 'Elke maand opzijzetten in €',
  '(optional: this amount is kept out of your free to spend)':
    '(optioneel: dit bedrag telt niet mee in je vrij te besteden)',
  'Add goal': 'Doel toevoegen',
  'Milestone reached: see your nudges 🔔': 'Mijlpaal gehaald: kijk bij je seintjes 🔔',
  'Set aside: it is part of your payday plan from now on.':
    'Opzijgezet: het hoort vanaf nu bij je plan voor betaaldag.',
  'Date moved.': 'Datum verplaatst.',
  'of {target}': 'van {target}',
  '{saved}% saved; by now {expected}% would be on schedule':
    '{saved}% gespaard; op schema zou je nu op {expected}% zitten',
  'On schedule you would have {amount} by now': 'Op schema zou je nu {amount} hebben',
  'Still to save': 'Nog te sparen',
  'Should be at by now': 'Volgens schema nu',
  Pace: 'Tempo',
  'Needed per month': 'Nodig per maand',
  'Days left': 'Dagen te gaan',
  'Days late': 'Dagen te laat',
  'Set aside monthly': 'Per maand opzij',
  'Behind schedule: two ways to get back on it': 'Achter op schema: twee manieren om weer bij te komen',
  'Set aside {amount} a month<small>and keep {date}</small>':
    '{amount} per maand opzijzetten<small>en {date} aanhouden</small>',
  'You set aside {amount} a month, enough to make it by {date}.':
    'Je zet {amount} per maand opzij, genoeg om het op {date} te halen.',
  'Move the date to {date}<small>and keep saving as you do</small>':
    'Datum verplaatsen naar {date}<small>en blijven sparen zoals nu</small>',
  'Add money': 'Geld erin',
  'Take out': 'Eruit',
  'Remove the goal "{goal}"?': 'Het doel "{goal}" verwijderen?',
  '{amount} every quarter': '{amount} elk kwartaal',
  '{amount} twice a year': '{amount} twee keer per jaar',
  '{amount} once a year': '{amount} één keer per jaar',
  '💸 Pay yourself first': '💸 Betaal eerst jezelf',
  'To do': 'Te doen',
  'Your income of <b>{income}</b> came in on {date}. Move <b>{amount}</b> to your savings now, before the month starts spending it.':
    'Je inkomen van <b>{income}</b> kwam binnen op {date}. Boek nu <b>{amount}</b> over naar je spaargeld, voordat het deze maand opgaat.',
  'Progress of your transfer': 'Voortgang van je overboeking',
  Asked: 'Gevraagd',
  'Bank accepted': 'Bank akkoord',
  'Money moved': 'Geld overgemaakt',
  'Your bank accepted the transfer and is carrying it out.':
    'Je bank heeft de overboeking geaccepteerd en voert die nu uit.',
  'We asked your bank to move it.': 'We hebben je bank gevraagd het over te boeken.',
  'From {from} to {to}. You get the outcome here and as a nudge; if nothing is heard by {date} we tell you so.':
    'Van {from} naar {to}. De uitkomst zie je hier en krijg je als seintje; horen we op {date} nog niets, dan laten we je dat weten.',
  "The transfer didn't go through.": 'De overboeking is niet gelukt.',
  'Your bank did not answer in time.': 'Je bank reageerde niet op tijd.',
  'Your bank refused it.': 'Je bank heeft de overboeking geweigerd.',
  'Nothing was moved.': 'Er is niets overgeboekt.',
  'Skip this month': 'Deze maand overslaan',
  'I moved it myself': 'Ik heb het zelf overgeboekt',
  'Try again': 'Opnieuw proberen',
  'Move it for me': 'Boek het voor me over',
  '"Move it for me" asks your bank to move it from {from} to {to}.':
    'Met "Boek het voor me over" vraag je je bank het over te boeken van {from} naar {to}.',
  '"I moved it myself" adds the amounts to your goals. A transfer of at least this amount to one of your own accounts ticks it off by itself.':
    'Met "Ik heb het zelf overgeboekt" tel je de bedragen bij je doelen op. Een overboeking van minstens dit bedrag naar een van je eigen rekeningen vinkt het vanzelf af.',
  'When your next income arrives (expected {date}) you get a nudge to move <b>{amount}</b> to your goals first: {plan}.':
    'Als je volgende inkomen binnenkomt (verwacht op {date}) krijg je een seintje om eerst <b>{amount}</b> naar je doelen over te boeken: {plan}.',
  'Give a goal a monthly amount and you get a nudge on payday to move it before you spend.':
    'Geef een doel een maandbedrag en je krijgt op betaaldag een seintje om het over te boeken voordat je het uitgeeft.',
  'Last payday ({date}): skipped.': 'Vorige betaaldag ({date}): overgeslagen.',
  'Last payday ({date}): {amount} moved.': 'Vorige betaaldag ({date}): {amount} overgeboekt.',
  'Last payday ({date}): {amount} moved, confirmed by your bank.':
    'Vorige betaaldag ({date}): {amount} overgeboekt, bevestigd door je bank.',
  'Last payday ({date}): {amount} moved, seen in your transactions.':
    'Vorige betaaldag ({date}): {amount} overgeboekt, gezien in je transacties.',
  '🎯 {goal}: {monthly} a month now; {needed} gets you there in time':
    '🎯 {goal}: nu {monthly} per maand; met {needed} haal je het op tijd',
  '🎯 {goal}: no monthly amount yet; {needed} gets you there in time':
    '🎯 {goal}: nog geen maandbedrag; met {needed} haal je het op tijd',
  'Use {amount}': '{amount} gebruiken',
  '🧾 Smooth your yearly bills': '🧾 Spreid je jaarlijkse rekeningen',
  'Switch off': 'Uitzetten',
  'Switch on': 'Aanzetten',
  'No quarterly, half-yearly or yearly bills found yet. They appear here once they are recognised under Recurring.':
    'Nog geen rekeningen per kwartaal, halfjaar of jaar gevonden. Ze verschijnen hier zodra ze onder Terugkerend zijn herkend.',
  'Free to spend keeps <b>{reserved}</b> apart for bills that are not due yet, growing by about {monthly} a month. When a bill lands, the money is already there.':
    'Vrij te besteden houdt <b>{reserved}</b> apart voor rekeningen die nog moeten komen; dat groeit met ongeveer {monthly} per maand. Komt er een rekening, dan ligt het geld al klaar.',
  'Your yearly bills come to <b>{monthly} a month</b>. Switch this on and free to spend sets that aside bit by bit ({amount} by today), so a big bill does not empty the month it lands in.':
    'Je jaarlijkse rekeningen komen neer op <b>{monthly} per maand</b>. Zet dit aan en vrij te besteden zet dat beetje bij beetje opzij ({amount} tot vandaag), zodat een grote rekening niet de hele maand leegtrekt.',
  'next {date}': 'volgende {date}',
  'a month': 'per maand',
  'due before payday': 'te betalen vóór betaaldag',
  'put by now': 'nu opzijgezet',
  Goals: 'Doelen',
  'Save towards something with a target and a date, move the money on payday, and spread your big bills over the year.':
    'Spaar ergens voor met een doelbedrag en een datum, boek het geld over op betaaldag en spreid je grote rekeningen over het jaar.',
  '+ New goal': '+ Nieuw doel',
  'No goals yet. Add one and you get a nudge at 25, 50, 75 and 100% — and a heads-up when you fall behind.':
    'Nog geen doelen. Voeg er een toe en je krijgt een seintje bij 25, 50, 75 en 100% — en een waarschuwing als je achter raakt.',
  '{amount} saved across {n} goals.': '{amount} gespaard, verdeeld over {n} doelen.',
  'Nudges for goals: a message at every milestone, and one when your pace drops below {pct}% of schedule. Change the wording or the limits under <a>Nudges</a>; the number behind it is the calculation <calc>Savings pace</calc>.':
    'Seintjes voor doelen: een bericht bij elke mijlpaal, en een als je tempo onder {pct}% van het schema zakt. Pas de tekst of de grenzen aan onder <a>Seintjes</a>; het getal erachter is de berekening <calc>Savings pace</calc>.',
  'made it': 'gehaald',
  'not this time': 'deze keer niet',
  stopped: 'gestopt',
  'Stop the challenge "{title}"? It does not count for your streak.':
    'De uitdaging "{title}" stoppen? Die telt dan niet mee voor je reeks.',
  Challenges: 'Uitdagingen',
  '🔥 {n} in a row': '🔥 {n} op rij',
  '🏅 {n} made': '🏅 {n} gehaald',
  'Something short to try with your money. You only start it: the app keeps count from your payments, and tells you how it went.':
    'Iets korts om met je geld te proberen. Jij start het alleen: de app telt mee aan de hand van je betalingen en vertelt je hoe het ging.',
  '{pct}% of its days have passed': '{pct}% van de dagen is voorbij',
  'Earlier challenges ({n})': 'Eerdere uitdagingen ({n})',
  'in {n} years': 'over {n} jaar',
  'in {n} month': 'over {n} maand',
  'in {n} months': 'over {n} maanden',
  tomorrow: 'morgen',
  'in {n} days': 'over {n} dagen',
  '{saved} of {target} saved': '{saved} van {target} gespaard',
  'Amount to save for {name}': 'Bedrag om te sparen voor {name}',
  'Save for it': 'Hiervoor sparen',
  'not counted': 'telt niet mee',
  '{amount} a quarter': '{amount} per kwartaal',
  '{amount} a month': '{amount} per maand',
  'From {date}.': 'Vanaf {date}.',
  'Started on {date}: your own payments show it now.': 'Begonnen op {date}: je ziet het nu in je eigen betalingen.',
  '{name}, more left a quarter': '{name}, meer over per kwartaal',
  '{name}, more left a month': '{name}, meer over per maand',
  '{name}, more going out a quarter': '{name}, meer uitgaven per kwartaal',
  '{name}, more going out a month': '{name}, meer uitgaven per maand',
  'Change day': 'Dag wijzigen',
  'Remove {name}': '{name} verwijderen',
  'The plan <small>· {saved} of {goals} saved for, {arranged} of {checks} arranged</small>':
    'Het plan <small>· voor {saved} van {goals} wordt gespaard, {arranged} van {checks} geregeld</small>',
  'Save for': 'Sparen voor',
  'Every month': 'Elke maand',
  'See the year ahead ›': 'Bekijk het jaar vooruit ›',
  Arrange: 'Regelen',
  'Go ›': 'Erheen ›',
  'Life events': 'Levensgebeurtenissen',
  '+ Add a life event': '+ Levensgebeurtenis toevoegen',
  'Plan for what is coming. For each life event the app suggests what to save for and what to arrange; the amounts are examples to change.':
    'Plan wat eraan komt. Bij elke levensgebeurtenis stelt de app voor waarvoor je kunt sparen en wat je moet regelen; de bedragen zijn voorbeelden die je kunt aanpassen.',
  '🏡 Did you buy a home?': '🏡 Heb je een huis gekocht?',
  'If you did, add your mortgage: the app then shows what is left to repay and warns you before your payment changes.':
    'Zo ja, voeg dan je hypotheek toe: de app laat dan zien wat je nog moet aflossen en waarschuwt je voordat je maandbedrag verandert.',
  'Yes, add my mortgage': 'Ja, voeg mijn hypotheek toe',
  'Life event': 'Levensgebeurtenis',
  'When?': 'Wanneer?',
  '(planned, or when it happened)': '(gepland, of wanneer het gebeurde)',
  'Moving in together, buying a home, getting married or a baby on the way? Add it and see what to plan for.':
    'Ga je samenwonen, een huis kopen, trouwen of is er een baby op komst? Voeg het toe en zie waar je rekening mee moet houden.',
  'Not known yet': 'Nog niet bekend',
  'E, F or G': 'E, F of G',
  'C or D': 'C of D',
  'A or B': 'A of B',
  'A+ or A++': 'A+ of A++',
  'What you can borrow': 'Wat je kunt lenen',
  'Price of the home in €': 'Prijs van de woning in €',
  'Your gross income a year in €': 'Je bruto-inkomen per jaar in €',
  "Partner's gross income a year in €": 'Bruto-inkomen van je partner per jaar in €',
  'Only when buying together': 'Alleen als je samen koopt',
  'Interest rate in %': 'Rentepercentage',
  'Rate fixed for': 'Rentevaste periode',
  '{n} year': '{n} jaar',
  '{n} years': '{n} jaar',
  'Energy label of the home': 'Energielabel van de woning',
  'Life insurance premium a month in €': 'Premie overlijdensrisicoverzekering per maand in €',
  'From a quote, e.g. 20': 'Uit een offerte, bijv. 20',
  'Each of us is from 18 to 35 and buys a first home to live in':
    'Ieder van ons is 18 tot 35 jaar en koopt voor het eerst een woning om zelf in te wonen',
  'Work it out': 'Berekenen',
  'Change the figures': 'Cijfers wijzigen',
  Clear: 'Wissen',
  'An indication by the lending norms of {year}, simplified: a mortgage adviser works out what you can really borrow. It is not advice.':
    'Een indicatie volgens de leennormen van {year}, vereenvoudigd: een hypotheekadviseur berekent wat je echt kunt lenen. Dit is geen advies.',
  'Now that you bought it': 'Nu je de woning hebt gekocht',
  '✓ Your mortgage is in the app. <a>Mortgage ›</a>': '✓ Je hypotheek staat in de app. <a>Hypotheek ›</a>',
  'Add your mortgage': 'Voeg je hypotheek toe',
  'Pick the payment to your lender: what you worked out ({loan} at {rate}) is filled in, for you to check against your papers.':
    'Kies de betaling aan je geldverstrekker: wat je hebt berekend ({loan} tegen {rate}) is al ingevuld, zodat je het naast je papieren kunt leggen.',
  '✓ Your term life insurance is in the app.': '✓ Je overlijdensrisicoverzekering staat in de app.',
  'Add your term life insurance': 'Voeg je overlijdensrisicoverzekering toe',
  'Pick the payment of its premium, so the app shows it with your other insurance: {insured} insured, falling with the mortgage.':
    'Kies de betaling van de premie, dan toont de app die bij je andere verzekeringen: {insured} verzekerd, dalend met de hypotheek.',
  'You can borrow about': 'Je kunt ongeveer lenen',
  'Fill in a gross income to work it out.': 'Vul een bruto-inkomen in om het te berekenen.',
  'Your income sets the limit, with {extra} more for the energy label.':
    'Je inkomen bepaalt de grens, met {extra} extra voor het energielabel.',
  'Your income sets the limit.': 'Je inkomen bepaalt de grens.',
  'The price sets the limit: a mortgage is at most the value of the home. Your income allows {amount}.':
    'De prijs bepaalt de grens: een hypotheek is hooguit de waarde van de woning. Op basis van je inkomen kun je {amount} lenen.',
  'Own money needed': 'Eigen geld nodig',
  '{above} of the price and {costs} in costs. The goal below saves for it.':
    '{above} van de prijs en {costs} aan kosten. Met het doel hieronder spaar je ervoor.',
  '{costs} in costs. The goal below saves for it.': '{costs} aan kosten. Met het doel hieronder spaar je ervoor.',
  'A month, after tax': 'Per maand, netto',
  'Mortgage and term life insurance. Counted under Every month.':
    'Hypotheek en overlijdensrisicoverzekering. Telt mee onder Elke maand.',
  'How it adds up': 'Zo is het berekend',
  'A lender tests with {rate} (at least 5% when the rate is fixed for less than ten years): of {income} a year together, {share} may go to the mortgage.':
    'Een geldverstrekker toetst met {rate} (minstens 5% als de rente korter dan tien jaar vaststaat): van samen {income} per jaar mag {share} naar de hypotheek.',
  'A lender tests with {rate}: of {income} a year together, {share} may go to the mortgage.':
    'Een geldverstrekker toetst met {rate}: van samen {income} per jaar mag {share} naar de hypotheek.',
  'A lender tests with {rate} (at least 5% when the rate is fixed for less than ten years): of {income} a year, {share} may go to the mortgage.':
    'Een geldverstrekker toetst met {rate} (minstens 5% als de rente korter dan tien jaar vaststaat): van {income} per jaar mag {share} naar de hypotheek.',
  'A lender tests with {rate}: of {income} a year, {share} may go to the mortgage.':
    'Een geldverstrekker toetst met {rate}: van {income} per jaar mag {share} naar de hypotheek.',
  'That allows {amount}, energy label included ({extra}).':
    'Daarmee kun je {amount} lenen, inclusief energielabel ({extra}).',
  'That allows {amount}.': 'Daarmee kun je {amount} lenen.',
  'It fits the National Mortgage Guarantee (up to {limit}), which often gives a lower rate.':
    'Dat past binnen de Nationale Hypotheek Garantie (tot {limit}), wat vaak een lagere rente geeft.',
  'It is above the limit of the National Mortgage Guarantee ({limit}).':
    'Dat is meer dan de grens van de Nationale Hypotheek Garantie ({limit}).',
  'Transfer tax': 'Overdrachtsbelasting',
  '2%, none for starters up to a price of {limit}': '2%, niets voor starters tot een prijs van {limit}',
  'National Mortgage Guarantee': 'Nationale Hypotheek Garantie',
  '0.4% of the mortgage': '0,4% van de hypotheek',
  Notary: 'Notaris',
  'an example': 'een voorbeeld',
  Valuation: 'Taxatie',
  'Mortgage advice': 'Hypotheekadvies',
  'Costs of buying': 'Kosten koper',
  'Mortgage payment': 'Maandbedrag hypotheek',
  'the same every month over 30 years, at {rate}': 'elke maand hetzelfde gedurende 30 jaar, tegen {rate}',
  'Interest back from the tax office': 'Rente terug van de Belastingdienst',
  'at most 37.56% of the interest, after the notional rental value':
    'hooguit 37,56% van de rente, na het eigenwoningforfait',
  'Term life insurance': 'Overlijdensrisicoverzekering',
  '{insured} insured, falling with the mortgage; an example premium':
    '{insured} verzekerd, dalend met de hypotheek; een voorbeeldpremie',
  '{insured} insured, falling with the mortgage': '{insured} verzekerd, dalend met de hypotheek',
  'A month, the first year': 'Per maand, het eerste jaar',
  'on track': 'op schema',
  'going fast': 'gaat hard',
  'used up': 'op',
  '{name}: {spent} of {budget} spent; an even pace would be at {expected} today':
    '{name}: {spent} van {budget} uitgegeven; in een gelijkmatig tempo zou je vandaag op {expected} zitten',
  'Budget {amount}': 'Budget {amount}',
  'An even pace would be at {amount} today': 'In een gelijkmatig tempo zou je vandaag op {amount} zitten',
  Budgets: 'Budgetten',
  '+ Add budget': '+ Budget toevoegen',
  'An amount per category for your financial month ({start} to {end}, {n} day left). "Per week" is what is left, spread over those days.':
    'Een bedrag per categorie voor je financiële maand ({start} tot en met {end}, nog {n} dag). "Per week" is wat er over is, verdeeld over die dagen.',
  'An amount per category for your financial month ({start} to {end}, {n} days left). "Per week" is what is left, spread over those days.':
    'Een bedrag per categorie voor je financiële maand ({start} tot en met {end}, nog {n} dagen). "Per week" is wat er over is, verdeeld over die dagen.',
  'Budget per month': 'Budget per maand',
  'Set budget': 'Budget instellen',
  'You usually spend about {amount} a month here.': 'Je geeft hier meestal ongeveer {amount} per maand uit.',
  'Start from what you usually spend': 'Begin met wat je meestal uitgeeft',
  'The categories of everyday spending where most goes out, each at your usual amount per month. You can change or remove every one of them afterwards.':
    'De categorieën van je dagelijkse uitgaven waar het meeste naartoe gaat, elk met je gebruikelijke bedrag per maand. Je kunt ze daarna allemaal aanpassen of verwijderen.',
  'Set this budget': 'Dit budget instellen',
  'Set these {n} budgets': 'Deze {n} budgetten instellen',
  'No budgets yet. A budget for one or two categories you want to keep an eye on is enough to start.':
    'Nog geen budgetten. Een budget voor een of twee categorieën die je in de gaten wilt houden is genoeg om te beginnen.',
  '{spent} of {budget}': '{spent} van {budget}',
  'Budget for {name}': 'Budget voor {name}',
  '<b>{left}</b> left · <b>{weekly}</b> per week': '<b>{left}</b> over · <b>{weekly}</b> per week',
  '<b>{amount}</b> over': '<b>{amount}</b> boven budget',
  'Yes, it fits': 'Ja, het past',
  'It fits, but only just': 'Het past, maar net aan',
  'No, not on that day': 'Nee, niet op die dag',
  'Planned payment': 'Geplande betaling',
  'Can I afford this?': 'Kan ik dit betalen?',
  'Fill in what it costs and the day you would pay. The app puts it into your outlook and tells you whether your balance stays above your buffer afterwards.':
    'Vul in wat het kost en op welke dag je zou betalen. De app zet het in je vooruitblik en vertelt of je saldo daarna boven je buffer blijft.',
  'What is it?': 'Wat is het?',
  'What is it? e.g. Festival ticket': 'Wat is het? Bijv. festivalticket',
  'What it costs': 'Wat het kost',
  '€ amount': '€ bedrag',
  'The day you would pay': 'De dag waarop je zou betalen',
  Check: 'Controleren',
  'With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}, which stays {above} above your buffer of {buffer}.':
    'Met {amount} op {day} is je laagste saldo tot {until} <b>{lowest}</b> op {lowestDay}, en dat blijft {above} boven je buffer van {buffer}.',
  'With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}.':
    'Met {amount} op {day} is je laagste saldo tot {until} <b>{lowest}</b> op {lowestDay}.',
  'With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}: above zero, but {below} below your buffer of {buffer}.':
    'Met {amount} op {day} is je laagste saldo tot {until} <b>{lowest}</b> op {lowestDay}: boven nul, maar {below} onder je buffer van {buffer}.',
  'With {amount} on {day}, your lowest balance until {until} is <b>{lowest}</b> on {lowestDay}: below zero.':
    'Met {amount} op {day} is je laagste saldo tot {until} <b>{lowest}</b> op {lowestDay}: onder nul.',
  'Without it the lowest would be {amount}.': 'Zonder deze betaling zou het laagste saldo {amount} zijn.',
  'Up to {amount} would fit on that day with your buffer kept.':
    'Tot {amount} zou op die dag passen zonder je buffer aan te spreken.',
  'Nothing extra fits on that day with your buffer kept. A later day, after your income, may fit.':
    'Op die dag past er niets extra zonder je buffer aan te spreken. Een latere dag, na je inkomen, past misschien wel.',
  'It is more than your free to spend of {amount}: part of it comes out of what you keep apart for your goals and bills until your next income.':
    'Het is meer dan je vrij te besteden van {amount}: een deel gaat af van wat je apart houdt voor je doelen en rekeningen tot je volgende inkomen.',
  'Counted with your expected payments and incomes and your usual day-to-day spending of {amount} a day. A prediction, not a promise.':
    'Berekend met je verwachte betalingen en inkomsten en je gebruikelijke dagelijkse uitgaven van {amount} per dag. Een voorspelling, geen belofte.',
  'Planned: it now counts in your outlook and in free to spend. You can remove it under Recurring.':
    'Gepland: het telt nu mee in je vooruitblik en in vrij te besteden. Je kunt het verwijderen onder Terugkerend.',
  'Plan it: keep it in my outlook': 'Plan het: zet het in mijn vooruitblik',
  'You get it': 'Je krijgt het',
  'You may be missing out': 'Je loopt het misschien mis',
  'Worth checking': 'Het checken waard',
  'Probably not': 'Waarschijnlijk niet',
  'Not for you now': 'Nu niet voor jou',
  'Not for you': 'Niet voor jou',
  'It also depends on what the app cannot see: {conditions}':
    'Het hangt ook af van wat de app niet kan zien: {conditions}',
  'Not for me': 'Niet voor mij',
  'Ask me again': 'Vraag het me opnieuw',
  'A signal, not a decision: the app sees what comes in after tax, what is on your accounts and what you pay, and compares it with the limits of {year} for two people. The Tax Office (Dienst Toeslagen) decides.':
    'Een signaal, geen besluit: de app ziet wat er netto binnenkomt, wat er op je rekeningen staat en wat je betaalt, en vergelijkt dat met de grenzen van {year} voor twee personen. Dienst Toeslagen beslist.',
  'A signal, not a decision: the app sees what comes in after tax, what is on your accounts and what you pay, and compares it with the limits of {year} for one person. The Tax Office (Dienst Toeslagen) decides.':
    'Een signaal, geen besluit: de app ziet wat er netto binnenkomt, wat er op je rekeningen staat en wat je betaalt, en vergelijkt dat met de grenzen van {year} voor één persoon. Dienst Toeslagen beslist.',
  'A signal, not a decision: the app sees what comes in after tax (about {income} a year), what is on your accounts and what you pay, and compares it with the limits of {year} for two people. The Tax Office (Dienst Toeslagen) decides.':
    'Een signaal, geen besluit: de app ziet wat er netto binnenkomt (ongeveer {income} per jaar), wat er op je rekeningen staat en wat je betaalt, en vergelijkt dat met de grenzen van {year} voor twee personen. Dienst Toeslagen beslist.',
  'A signal, not a decision: the app sees what comes in after tax (about {income} a year), what is on your accounts and what you pay, and compares it with the limits of {year} for one person. The Tax Office (Dienst Toeslagen) decides.':
    'Een signaal, geen besluit: de app ziet wat er netto binnenkomt (ongeveer {income} per jaar), wat er op je rekeningen staat en wat je betaalt, en vergelijkt dat met de grenzen van {year} voor één persoon. Dienst Toeslagen beslist.',
  'A signal from your bank data, not a decision: the app cannot see everything.':
    'Een signaal uit je bankgegevens, geen besluit: de app kan niet alles zien.',
  'Allowances and reminders: nothing to check now': 'Toeslagen en herinneringen: nu niets om na te kijken',
  'Money you may be missing': 'Geld dat je misschien misloopt',
  'Many people never apply for an allowance they have a right to, or miss a date that costs money. This is what your bank data says about yours.':
    'Veel mensen vragen een toeslag waar ze recht op hebben nooit aan, of missen een datum die geld kost. Dit zeggen je bankgegevens over jouw situatie.',
  'Budget set: {amount} a month for {name}. You follow it under Insights.':
    'Budget ingesteld: {amount} per maand voor {name}. Je volgt het onder Inzicht.',
  'One step to turn it around': 'Eén stap om het tij te keren',
  'The level of your balance went down by about <b>{amount} a month</b>.':
    'Je saldo is met ongeveer <b>{amount} per maand</b> gedaald.',
  '{icon} In the last 30 days {now} went to <b>{name}</b>, {saves} more than the {usual} you usually spend there. Back at your usual, that is {saves} a month that stays with you.':
    '{icon} In de laatste 30 dagen ging {now} naar <b>{name}</b>, {saves} meer dan de {usual} die je daar meestal uitgeeft. Terug naar je gebruikelijke bedrag houd je {saves} per maand over.',
  'Set a budget of {amount} a month': 'Stel een budget in van {amount} per maand',
  'See where it goes': 'Bekijk waar het heen gaat',
  'No category of everyday spending grew much. Your {n} subscription costs {amount} a month: one you no longer use is the quickest saving.':
    'Geen enkele categorie van je dagelijkse uitgaven is sterk gegroeid. Je {n} abonnement kost {amount} per maand: een abonnement opzeggen dat je niet meer gebruikt is de snelste besparing.',
  'No category of everyday spending grew much. Your {n} subscriptions cost {amount} a month together: one you no longer use is the quickest saving.':
    'Geen enkele categorie van je dagelijkse uitgaven is sterk gegroeid. Je {n} abonnementen kosten samen {amount} per maand: een abonnement opzeggen dat je niet meer gebruikt is de snelste besparing.',
  'Look through your subscriptions': 'Loop je abonnementen na',
  'Nothing stands out in your everyday spending or subscriptions. Look at the expected payments below for one that changed.':
    'Er valt niets op in je dagelijkse uitgaven of abonnementen. Kijk bij de verwachte betalingen hieronder of er een is veranderd.',
  'Your income varies': 'Je inkomen wisselt',
  'Over the last {n} months between <b>{lowest}</b> and <b>{highest}</b> came in per month. A careful month is <b>{careful}</b>: the lowest of them.':
    'In de laatste {n} maanden kwam er per maand tussen <b>{lowest}</b> en <b>{highest}</b> binnen. Een voorzichtige maand is <b>{careful}</b>: de laagste daarvan.',
  'Income per month: {months}. A month costs about {costs}.':
    'Inkomen per maand: {months}. Een maand kost ongeveer {costs}.',
  'Your fixed costs and usual day-to-day spending come to about {costs} a month (the line).':
    'Je vaste lasten en gebruikelijke dagelijkse uitgaven komen op ongeveer {costs} per maand (de lijn).',
  'A careful month covers that, with {amount} left.': 'Een voorzichtige maand dekt dat, met {amount} over.',
  'A careful month is {amount} short of that, so a low month leans on a good one.':
    'Een voorzichtige maand komt {amount} tekort, dus een lage maand leunt op een goede.',
  'Keep {amount} as a buffer': 'Houd {amount} aan als buffer',
  'Your buffer is {amount} now.': 'Je buffer is nu {amount}.',
  'Free to spend then leaves that amount alone.': 'Vrij te besteden blijft dan van dat bedrag af.',
  'Free to spend counts only income the app expects from a pattern. Money that may or may not come is added the day it arrives, never before.':
    'Vrij te besteden telt alleen inkomen mee dat de app op basis van een patroon verwacht. Geld dat misschien komt, telt pas mee op de dag dat het binnenkomt, nooit eerder.',
  'Your financial month runs from income to income.': 'Je financiële maand loopt van inkomen tot inkomen.',
  'Your month is the calendar month.': 'Je maand is de kalendermaand.',
  'Your financial month starts on day {day}, or the banking day before it.':
    'Je financiële maand begint op dag {day}, of op de bankwerkdag ervoor.',
  'Your financial month starts on day {day}.': 'Je financiële maand begint op dag {day}.',
  'My month starts': 'Mijn maand begint',
  'Day, when it cannot follow my income': 'Dag, als het mijn inkomen niet kan volgen',
  'Day of the month': 'Dag van de maand',
  '1 to 28': '1 tot en met 28',
  'Start on the banking day before a weekend or bank holiday': 'Begin op de bankwerkdag vóór een weekend of feestdag',
  'Follow banking days': 'Bankwerkdagen volgen',
};
