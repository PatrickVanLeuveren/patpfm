/** Investments, insurance, loans and cover (investmentspage.tsx, investment.tsx, investroom.tsx, insurance.tsx, loan.tsx, cover.tsx, productstart.tsx). */
export const products: Record<string, string> = {
  // investmentspage.tsx
  'Your investments': 'Je beleggingen',
  'The index funds behind your investment plans: what they are worth and how your money is spread, worked out from your deposits and the split you set.':
    'De indexfondsen achter je beleggingsplannen: wat ze waard zijn en hoe je geld is gespreid, berekend uit je inleg en de verdeling die je hebt ingesteld.',
  'Worth now': 'Waarde nu',
  'at the prices of {date}': 'tegen de koersen van {date}',
  'Paid in': 'Inleg',
  'your deposits, minus what came back': 'je inleg, min wat is teruggekomen',
  Result: 'Resultaat',
  '{pct} on what you put in': '{pct} op je inleg',
  'Fund costs a year': 'Fondskosten per jaar',
  'ongoing charges, taken from the price': 'lopende kosten, verrekend in de koers',
  'Prices come from an <b>emulated price feed</b>, not from the market: the figures show how it works, not what your funds are really worth.':
    'De koersen komen uit een <b>nagebootste koersbron</b>, niet van de beurs: de cijfers laten zien hoe het werkt, niet wat je fondsen echt waard zijn.',
  "Your provider's app has the real value; you last noted {values}.":
    'In de app van je aanbieder staat de echte waarde; je noteerde het laatst {values}.',
  '{amount} on {date}': '{amount} op {date}',
  'How it is spread': 'Hoe het is gespreid',
  'By fund': 'Per fonds',
  'Shares and bonds': 'Aandelen en obligaties',
  'By region': 'Per regio',
  "A fund's region spread is the fund house's own, for the whole fund. Shares go up and down more than bonds.":
    'De spreiding over regio’s van een fonds is die van de fondsaanbieder zelf, voor het hele fonds. Aandelen schommelen meer dan obligaties.',
  'These are your own numbers, not advice. Investing carries risk: the value can go down as well as up.':
    'Dit zijn je eigen cijfers, geen advies. Beleggen brengt risico’s met zich mee: de waarde kan dalen en stijgen.',
  'Another investment plan?': 'Nog een beleggingsplan?',
  'example figures': 'voorbeeldcijfers',
  'The plan ›': 'Het plan ›',
  '{monthly} a month since {date}; {putIn} put in so far.':
    '{monthly} per maand sinds {date}; tot nu toe {putIn} ingelegd.',
  '{monthly} a month; {putIn} put in so far.': '{monthly} per maand; tot nu toe {putIn} ingelegd.',
  Fund: 'Fonds',
  'Of each deposit': 'Van elke inleg',
  Units: 'Aantal',
  Price: 'Koers',
  Worth: 'Waarde',
  '{asset} · {pct}% costs a year': '{asset} · {pct}% kosten per jaar',
  shares: 'aandelen',
  bonds: 'obligaties',
  property: 'vastgoed',
  "Each deposit buys the funds by this split at that day's price; money that came back sells the same share of each.":
    'Met elke inleg worden de fondsen volgens deze verdeling gekocht tegen de koers van die dag; komt er geld terug, dan wordt van elk fonds hetzelfde deel verkocht.',
  'Change the split': 'Verdeling wijzigen',
  'Change which funds your plan buys.': 'Wijzig welke fondsen je plan koopt.',
  "Which index funds does this plan buy? Look it up in your provider's app and set the share of each deposit.":
    'Welke indexfondsen koopt dit plan? Zoek het op in de app van je aanbieder en stel in welk deel van elke inleg naar welk fonds gaat.',
  'Share of each deposit, in percent': 'Deel van elke inleg, in procenten',
  'Remove {name}': '{name} verwijderen',
  'Together {total}%: this must be 100%': 'Samen {total}%: dit moet 100% zijn',
  'Together {total}%': 'Samen {total}%',
  'Add a fund': 'Fonds toevoegen',
  'Save the split': 'Verdeling opslaan',
  'The funds are those of a made-up fund house, with emulated prices. The app uses the split for your own overview only.':
    'De fondsen zijn van een verzonnen fondsaanbieder, met nagebootste koersen. De app gebruikt de verdeling alleen voor je eigen overzicht.',
  'Add your investments': 'Voeg je beleggingen toe',
  'Do you put money into an investment account regularly? Pick that payment and answer <i>Is this an investment plan?</i> with yes. Then come back here to set which funds it buys.':
    'Zet je regelmatig geld op een beleggingsrekening? Kies die betaling en beantwoord <i>Is dit een beleggingsplan?</i> met ja. Kom daarna hier terug om in te stellen welke fondsen het koopt.',
  'Want to see how it works first? Under Preferences → Start again, the example couple <i>Living together, renting</i> has an index fund plan.':
    'Eerst zien hoe het werkt? Onder Voorkeuren → Opnieuw beginnen heeft het voorbeeldstel <i>Living together, renting</i> een plan met indexfondsen.',
  'How the value developed': 'Hoe de waarde zich ontwikkelde',
  Period: 'Periode',
  '1 year': '1 jaar',
  All: 'Alles',
  'Worth against put in': 'Waarde tegenover inleg',
  '{pct}, since {date}': '{pct}, sinds {date}',
  'Last 12 months': 'Laatste 12 maanden',
  'change in value, not counting the {amount} you put in':
    'verandering in waarde, zonder de {amount} die je hebt ingelegd',
  'Return a year': 'Rendement per jaar',
  'money-weighted: counts when each deposit went in': 'geldgewogen: telt mee wanneer je elke inleg deed',
  'shown after a year of deposits': 'te zien na een jaar inleggen',
  'From {date}: worth at the emulated prices of each week, against what was put in up to then. The split you set counts for every deposit, also the earlier ones. Past results are no guide to what comes.':
    'Vanaf {date}: de waarde tegen de nagebootste koersen van elke week, tegenover wat er tot dan toe is ingelegd. De verdeling die je hebt ingesteld geldt voor elke inleg, ook de eerdere. Resultaten uit het verleden zeggen niets over de toekomst.',
  'Worth at the emulated prices of each week, against what was put in up to then. The split you set counts for every deposit, also the earlier ones. Past results are no guide to what comes.':
    'De waarde tegen de nagebootste koersen van elke week, tegenover wat er tot dan toe is ingelegd. De verdeling die je hebt ingesteld geldt voor elke inleg, ook de eerdere. Resultaten uit het verleden zeggen niets over de toekomst.',
  'What it was worth and what was put in, week by week, from {date}: now {value} worth, {putIn} put in. Use the arrow keys to read a week.':
    'Wat het waard was en wat er is ingelegd, week voor week, vanaf {date}: nu {value} waard, {putIn} ingelegd. Gebruik de pijltjestoetsen om een week te lezen.',
  'Worth {amount}': 'Waarde {amount}',
  'Paid in {amount}': 'Inleg {amount}',
  'Week of {date}': 'Week van {date}',
  '{amount} <small>worth</small>': '{amount} <small>waard</small>',
  '{amount} put in · {result}': '{amount} ingelegd · {result}',

  // investment.tsx
  'You said this is not an investment plan, so it stays an ordinary recurring payment.':
    'Je gaf aan dat dit geen beleggingsplan is, dus het blijft een gewone terugkerende betaling.',
  Undo: 'Ongedaan maken',
  '{amount} goes to {name} every month': 'Er gaat elke maand {amount} naar {name}',
  '{amount} goes to {name} regularly': 'Er gaat regelmatig {amount} naar {name}',
  'Money goes to {name} every month': 'Er gaat elke maand geld naar {name}',
  'Money goes to {name} regularly': 'Er gaat regelmatig geld naar {name}',
  '📈 Is this an investment plan?': '📈 Is dit een beleggingsplan?',
  '{start}: {putIn} in {n} deposit since {date}.': '{start}: {putIn} in {n} storting sinds {date}.',
  '{start}: {putIn} in {n} deposits since {date}.': '{start}: {putIn} in {n} stortingen sinds {date}.',
  '{start}: {putIn} in {n} deposit.': '{start}: {putIn} in {n} storting.',
  '{start}: {putIn} in {n} deposits.': '{start}: {putIn} in {n} stortingen.',
  "If it is, the app keeps count of what you put in, and next to it what it is worth when you fill that in from your provider's app.":
    'Als dat zo is, houdt de app bij wat je inlegt, en daarnaast wat het waard is zodra je dat invult uit de app van je aanbieder.',
  'Yes, keep count': 'Ja, houd het bij',
  'It is not': 'Nee, dat is het niet',
  'Your investment plan': 'Je beleggingsplan',
  'Funds and value ›': 'Fondsen en waarde ›',
  'deposits from your bank': 'inleg volgens je bank',
  'value from your own figure': 'waarde volgens je eigen bedrag',
  'Put in so far': 'Tot nu toe ingelegd',
  '{n} deposit since {date}': '{n} storting sinds {date}',
  '{n} deposits since {date}': '{n} stortingen sinds {date}',
  '{n} deposit': '{n} storting',
  '{n} deposits': '{n} stortingen',
  '{amount} came back': '{amount} teruggekomen',
  'from your bank': 'volgens je bank',
  'on {date}, by your own figure': 'op {date}, volgens je eigen bedrag',
  Difference: 'Verschil',
  'against {amount} put in up to that day': 'tegenover {amount} inleg tot die dag',
  'Since then': 'Sindsdien',
  '{amount} put in': '{amount} ingelegd',
  'not in that value yet': 'zit nog niet in die waarde',
  'not filled in': 'niet ingevuld',
  'Fill it in': 'Vul het in',
  "Your figure is from {date}, more than three months ago. Look up what it is worth today in your provider's app and fill it in.":
    'Je bedrag is van {date}, meer dan drie maanden geleden. Zoek in de app van je aanbieder op wat het nu waard is en vul het in.',
  'Earlier values ({n})': 'Eerdere waarden ({n})',
  'The bank shows what you put in, not what it is worth: the value is the figure you enter. These are your own numbers, not advice. Investing carries risk: the value can go down as well as up.':
    'De bank laat zien wat je inlegt, niet wat het waard is: de waarde is het bedrag dat je zelf invult. Dit zijn je eigen cijfers, geen advies. Beleggen brengt risico’s met zich mee: de waarde kan dalen en stijgen.',
  'Fill in the value': 'Waarde invullen',
  'Update the value': 'Waarde bijwerken',
  'Forget this investment plan? It stays an ordinary recurring payment.':
    'Dit beleggingsplan vergeten? Het blijft een gewone terugkerende betaling.',
  'Not an investment plan': 'Geen beleggingsplan',
  'What is it worth?': 'Wat is het waard?',
  "Your provider's app or yearly statement shows it. Fill in the value and the day you read it; the earlier value is kept, so you see how it went.":
    'Je vindt het in de app of het jaaroverzicht van je aanbieder. Vul de waarde in en de dag waarop je die hebt afgelezen; de eerdere waarde blijft bewaard, zodat je ziet hoe het ging.',
  Value: 'Waarde',
  '€ 7,420': '€ 7.420',
  'Read on': 'Afgelezen op',
  'Nothing at hand? <a>Fill in an example figure</a> to see how it works.':
    'Niets bij de hand? <a>Vul een voorbeeldbedrag in</a> om te zien hoe het werkt.',

  // investroom.tsx
  'There is one month of bank data so far; the sums need three to know your usual spending.':
    'Er is nu één maand aan bankgegevens; voor de sommen zijn er drie nodig om je gewone uitgaven te kennen.',
  'There are {n} months of bank data so far; the sums need three to know your usual spending.':
    'Er zijn nu {n} maanden aan bankgegevens; voor de sommen zijn er drie nodig om je gewone uitgaven te kennen.',
  'First pay off {debts}: a loan like that usually costs more than investing brings in.':
    'Los eerst {debts} af: zo’n lening kost meestal meer dan beleggen oplevert.',
  '{list} and {last}': '{list} en {last}',
  'After the buffer and your goals there is less than {amount} left. Keep building your savings first.':
    'Na de buffer en je doelen blijft er minder dan {amount} over. Bouw eerst je spaargeld verder op.',
  'Your savings do not cover the buffer and your goals yet. Keep building them first.':
    'Je spaargeld is nog niet genoeg voor de buffer en je doelen. Bouw het eerst verder op.',
  'Lately more went out than came in. Investing works with money you can keep, month after month.':
    'De laatste tijd ging er meer uit dan er binnenkwam. Beleggen doe je met geld dat je kunt missen, maand na maand.',
  'Room to invest': 'Ruimte om te beleggen',
  'Your savings': 'Je spaargeld',
  'Put aside for your goals': 'Opzijgezet voor je doelen',
  'A buffer for setbacks': 'Een buffer voor tegenvallers',
  '{n} months of spending, {amount} a month': '{n} maanden aan uitgaven, {amount} per maand',
  'Left you may not need for years': 'Over, en misschien jarenlang niet nodig',
  'Short of a full buffer': 'Tekort voor een volle buffer',
  '✅ There is room to start investing. Money you will not need for five years or more can grow in a broad index fund; money you need sooner is better off in savings.':
    '✅ Er is ruimte om te beginnen met beleggen. Geld dat je vijf jaar of langer niet nodig hebt, kan groeien in een breed indexfonds; geld dat je eerder nodig hebt, staat beter op een spaarrekening.',
  'Not yet, because:': 'Nog niet, want:',
  'How do you start?': 'Hoe begin je?',
  'Choose a bank or broker with low costs for an investment account.':
    'Kies een bank of broker met lage kosten voor een beleggingsrekening.',
  'Pick a broad index fund, for example one that follows the whole world.':
    'Kies een breed indexfonds, bijvoorbeeld een fonds dat de hele wereld volgt.',
  'Set a monthly amount you can keep up, and leave the buffer in savings.':
    'Kies een maandelijkse inleg die je kunt volhouden, en laat de buffer op je spaarrekening staan.',
  'When the first deposit shows in your bank data, add it here as your investment plan.':
    'Zodra de eerste inleg in je bankgegevens staat, voeg je die hier toe als je beleggingsplan.',
  'These are sums, not advice: the app does not know your plans and does not choose for you. The value of an investment can go down as well as up.':
    'Dit zijn sommen, geen advies: de app kent je plannen niet en kiest niet voor je. De waarde van een belegging kan dalen en stijgen.',

  // productstart.tsx
  'Which payment goes to your lender?': 'Welke betaling gaat naar je geldverstrekker?',
  'These look like a mortgage payment:': 'Deze lijken op een hypotheekbetaling:',
  'No payment looks like a mortgage yet. Pick the one that goes to your lender:':
    'Er lijkt nog geen betaling op een hypotheek. Kies de betaling die naar je geldverstrekker gaat:',
  'There is no monthly payment going out to pick yet. Once your bank shows the monthly payment to your lender a few times, it appears here.':
    'Er is nog geen maandelijkse betaling om te kiezen. Zodra je bank de maandelijkse betaling aan je geldverstrekker een paar keer laat zien, verschijnt die hier.',
  'The payment to your lender usually starts within a month or two: payments that started since then are listed first.':
    'De betaling aan je geldverstrekker begint meestal binnen een maand of twee: betalingen die sindsdien zijn begonnen, staan bovenaan.',
  'Which payment goes to your investment account?': 'Welke betaling gaat naar je beleggingsrekening?',
  'These look like money going to an investment provider:':
    'Deze lijken op geld dat naar een beleggingsaanbieder gaat:',
  'No payment looks like an investment plan yet. Pick the one that goes to your provider:':
    'Er lijkt nog geen betaling op een beleggingsplan. Kies de betaling die naar je aanbieder gaat:',
  'There is no regular payment going out to pick yet. Once your bank shows a few deposits to your investment account, it appears here.':
    'Er is nog geen regelmatige betaling om te kiezen. Zodra je bank een paar stortingen op je beleggingsrekening laat zien, verschijnt die hier.',
  'Which payment goes to your insurer?': 'Welke betaling gaat naar je verzekeraar?',
  'These look like an insurance premium:': 'Deze lijken op een verzekeringspremie:',
  'No payment looks like an insurance yet. Pick the one that goes to your insurer:':
    'Er lijkt nog geen betaling op een verzekering. Kies de betaling die naar je verzekeraar gaat:',
  'There is no regular payment going out to pick yet. Once your bank shows the premium a few times, it appears here.':
    'Er is nog geen regelmatige betaling om te kiezen. Zodra je bank de premie een paar keer laat zien, verschijnt die hier.',
  'The premium of the term life insurance usually starts around the day you get the keys: payments that started since then are listed first.':
    'De premie van de overlijdensrisicoverzekering begint meestal rond de dag dat je de sleutel krijgt: betalingen die sindsdien zijn begonnen, staan bovenaan.',
  '🏡 You bought a home on {date}.': '🏡 Je hebt op {date} een huis gekocht.',
  'Not here yet? Come back once your bank shows it.':
    'Staat die er nog niet bij? Kom terug zodra je bank de betaling laat zien.',
  'Another payment ({n})': 'Een andere betaling ({n})',
  'Your other payments going out:': 'Je andere uitgaande betalingen:',
  'last on {date}': 'laatst op {date}',
  'Your mortgage and investments': 'Je hypotheek en beleggingen',
  'Your bank shows the payments, not the mortgage or the investments behind them. Add them here and each gets its own page in the menu.':
    'Je bank laat de betalingen zien, niet de hypotheek of de beleggingen erachter. Voeg ze hier toe en ze krijgen elk een eigen pagina in het menu.',
  '🏡 Add your mortgage': '🏡 Voeg je hypotheek toe',
  '📈 Add your investments': '📈 Voeg je beleggingen toe',

  // insurance.tsx
  Health: 'Zorg',
  Liability: 'Aansprakelijkheid',
  Contents: 'Inboedel',
  'Home (building)': 'Woning (opstal)',
  Car: 'Auto',
  Travel: 'Reis',
  'Legal aid': 'Rechtsbijstand',
  Life: 'Leven',
  Funeral: 'Uitvaart',
  'Something else': 'Iets anders',
  'You said this is not an insurance, so it stays an ordinary recurring payment.':
    'Je gaf aan dat dit geen verzekering is, dus het blijft een gewone terugkerende betaling.',
  '🛡️ Is this an insurance?': '🛡️ Is dit een verzekering?',
  "Say what it covers, and the app shows the premium per year and how it changed, what is left of your deductible, when it renews, and counts next year's premium in your outlook once your insurer sends it.":
    'Geef aan wat de verzekering dekt, en de app laat de premie per jaar zien en hoe die is veranderd, wat er over is van je eigen risico en wanneer de verzekering wordt verlengd. De premie van volgend jaar telt mee in je vooruitblik zodra je verzekeraar die stuurt.',
  '🏡 Is it the term life insurance for your home? You worked out {amount} insured, falling with the mortgage over {years} years.':
    '🏡 Is het de overlijdensrisicoverzekering voor je huis? Je rekende met {amount} verzekerd, dalend met de hypotheek over {years} jaar.',
  'Yes, the term life insurance': 'Ja, de overlijdensrisicoverzekering',
  'Another insurance': 'Een andere verzekering',
  'Yes, say what it covers': 'Ja, aangeven wat die dekt',
  'Your insurance': 'Je verzekering',
  'from your own figures': 'met je eigen cijfers',
  Premium: 'Premie',
  '<b>{amount}</b> a month': '<b>{amount}</b> per maand',
  '<b>{amount}</b> each time': '<b>{amount}</b> per keer',
  '{amount} a year': '{amount} per jaar',
  Changes: 'Wijzigingen',
  '{before} → {after} on {date}': '{before} → {after} op {date}',
  'From {date}': 'Vanaf {date}',
  '· {change} a month, {yearChange} a year': '· {change} per maand, {yearChange} per jaar',
  '· {change} a payment, {yearChange} a year': '· {change} per betaling, {yearChange} per jaar',
  'counted in your outlook': 'telt mee in je vooruitblik',
  'Deductible {year}': 'Eigen risico {year}',
  '<b>{used}</b> of {amount} used': '<b>{used}</b> van {amount} gebruikt',
  '{amount} can still be charged this year': 'dit jaar kan nog {amount} in rekening worden gebracht',
  'all used: no more deductible is charged this year': 'helemaal gebruikt: dit jaar betaal je geen eigen risico meer',
  '{n} bill from your bank': '{n} rekening volgens je bank',
  '{n} bills from your bank': '{n} rekeningen volgens je bank',
  Renews: 'Verlenging',
  'you can switch health insurer until {date}': 'je kunt tot {date} overstappen naar een andere zorgverzekeraar',
  "Has your insurer sent next year's premium? <a>Fill it in</a>, so your outlook counts with it from 1 January.":
    'Heeft je verzekeraar de premie voor volgend jaar gestuurd? <a>Vul die in</a>, dan rekent je vooruitblik er vanaf 1 januari mee.',
  'What your bank shows and the figures you entered. Not advice: your policy terms decide what is covered.':
    'Wat je bank laat zien en de cijfers die je hebt ingevuld. Geen advies: je polisvoorwaarden bepalen wat er gedekt is.',
  'Forget this insurance? It stays an ordinary recurring payment.':
    'Deze verzekering vergeten? Het blijft een gewone terugkerende betaling.',
  'Not an insurance': 'Geen verzekering',
  'What does it cover?': 'Wat dekt de verzekering?',
  "Your policy or the insurer's app has it. Only you see this; the rest is optional.":
    'Het staat op je polis of in de app van je verzekeraar. Alleen jij ziet dit; de rest is optioneel.',
  Covers: 'Dekking',
  'Health insurance renews on 1 January; you can switch insurer until 31 December.':
    'Een zorgverzekering wordt op 1 januari verlengd; je kunt tot en met 31 december overstappen.',
  'Renews on': 'Wordt verlengd op',
  '(optional)': '(optioneel)',
  'Deductible a year': 'Eigen risico per jaar',
  '€ 385 compulsory in 2026': '€ 385 verplicht in 2026',
  'New premium': 'Nieuwe premie',
  "from your insurer's letter, now {amount}": 'uit de brief van je verzekeraar, nu {amount}',
  'Nothing at hand? <a>Fill in example figures</a> that fit this payment.':
    'Niets bij de hand? <a>Vul voorbeeldcijfers in</a> die bij deze betaling passen.',
  '🛡️ Insurance': '🛡️ Verzekeringen',
  'a month · {amount} a year': 'per maand · {amount} per jaar',
  'The premiums found in your payments, {n} in all. Open one to say what it covers.':
    'De premies die in je betalingen zijn gevonden, {n} in totaal. Open er een om aan te geven wat die dekt.',
  'not told yet': 'nog niet aangegeven',

  // loan.tsx
  'Personal loan': 'Persoonlijke lening',
  'A fixed amount, repaid in fixed monthly payments': 'Een vast bedrag, afgelost in vaste maandbedragen',
  'Revolving credit': 'Doorlopend krediet',
  'A credit limit you can draw on again': 'Een kredietlimiet waaruit je opnieuw kunt opnemen',
  'Energy-saving loan': 'Energiebespaarlening',
  'For example from the Warmtefonds, for solar panels or insulation':
    'Bijvoorbeeld van het Warmtefonds, voor zonnepanelen of isolatie',
  'Study debt': 'Studieschuld',
  'At DUO, repaid from your income': 'Bij DUO, afgelost naar je inkomen',
  'From family or friends': 'Van familie of vrienden',
  'Money you borrowed privately': 'Geld dat je onderling hebt geleend',
  'Another debt you pay off': 'Een andere schuld die je aflost',
  Loan: 'Lening',
  'You said this is not a debt you pay off, so it stays an ordinary recurring payment.':
    'Je gaf aan dat dit geen schuld is die je aflost, dus het blijft een gewone terugkerende betaling.',
  '🧾 Is this a debt you are paying off?': '🧾 Is dit een schuld die je aflost?',
  '{start}, for {purpose}.': '{start}, voor {purpose}.',
  'Fill in what is still to repay from your statement, and the app shows what is left after each payment, how much of it is interest, and when you make the last one.':
    'Vul vanaf je overzicht in wat je nog moet aflossen, en de app laat zien wat er na elke betaling over is, hoeveel daarvan rente is en wanneer je de laatste doet.',
  'Yes, fill in what is left': 'Ja, invullen wat er over is',
  'Your debt': 'Je schuld',
  'Your loan': 'Je lening',
  'Still to repay': 'Nog af te lossen',
  'drawn of a {limit} limit · {available} can be drawn again':
    'opgenomen van een limiet van {limit} · {available} kun je opnieuw opnemen',
  'payment {n} of {total} paid': 'betaling {n} van {total} gedaan',
  '{amount} on {date}, less the repayments since': '{amount} op {date}, min de aflossingen sindsdien',
  'A payment': 'Een betaling',
  '{interest} interest ({rate}%), {repayment} repayment': '{interest} rente ({rate}%), {repayment} aflossing',
  'no interest: all of it is repayment': 'geen rente: alles is aflossing',
  'Last payment': 'Laatste betaling',
  '{n} to go, the last one {amount}': 'nog {n} te gaan, de laatste {amount}',
  '{n} to go': 'nog {n} te gaan',
  'by the end date of the pattern': 'volgens de einddatum van het patroon',
  'worked out from what is left; your outlook stops it after that':
    'berekend uit wat er over is; daarna stopt je vooruitblik ermee',
  'Interest still to pay': 'Nog te betalen rente',
  'if you keep paying {amount} a month': 'als je {amount} per maand blijft betalen',
  'if you keep paying {amount} each time': 'als je {amount} per keer blijft betalen',
  'Repaid extra': 'Extra afgelost',
  'in {n} payment to the same account, the last on {date}; taken off what is left':
    'in {n} betaling naar dezelfde rekening, de laatste op {date}; afgetrokken van wat er over is',
  'in {n} payments to the same account, the last on {date}; taken off what is left':
    'in {n} betalingen naar dezelfde rekening, de laatste op {date}; afgetrokken van wat er over is',
  'Paid so far': 'Tot nu toe betaald',
  'in {n} payment since {month}, from your bank': 'in {n} betaling sinds {month}, volgens je bank',
  'in {n} payments since {month}, from your bank': 'in {n} betalingen sinds {month}, volgens je bank',
  "The debt as you entered it and the repayments your bank shows. The app does not lend money and this is not advice: your lender's statement is what counts.":
    'De schuld zoals je die hebt ingevuld en de aflossingen die je bank laat zien. De app leent geen geld uit en dit is geen advies: het overzicht van je geldverstrekker is leidend.',
  'Forget this loan? It stays an ordinary recurring payment.':
    'Deze lening vergeten? Het blijft een gewone terugkerende betaling.',
  'Not a loan': 'Geen lening',
  'What kind of debt is it?': 'Wat voor schuld is het?',
  "Your lender's statement or app has the figures. Only you see this.":
    'De cijfers staan op het overzicht of in de app van je geldverstrekker. Alleen jij ziet dit.',
  Kind: 'Soort',
  'Drawn now': 'Nu opgenomen',
  'Interest a year': 'Rente per jaar',
  '(%, empty is none)': '(%, leeg is geen rente)',
  'Credit limit': 'Kredietlimiet',
  'The last payment comes from the end date of the pattern, {date}.':
    'De laatste betaling volgt uit de einddatum van het patroon, {date}.',
  'Without an end date on the pattern, the app works out the last payment from what is left.':
    'Zonder einddatum bij het patroon berekent de app de laatste betaling uit wat er over is.',
  "What it is for and the end date are under the pattern's details above.":
    'Waar het voor is en de einddatum staan hierboven bij de details van het patroon.',
  '🧾 Repayments': '🧾 Aflossingen',
  'still to repay · {amount} a month': 'nog af te lossen · {amount} per maand',
  'Debts you pay off to a lender, DUO or family, as you filled them in.':
    'Schulden die je aflost bij een geldverstrekker, DUO of familie, zoals je ze hebt ingevuld.',
  'Debt-free in <b>{month}</b> if you keep paying like this.':
    'Schuldenvrij in <b>{month}</b> als je zo blijft betalen.',
  'These look like repayments of a debt. Open one to fill in what is still to repay.':
    'Deze lijken op aflossingen van een schuld. Open er een om in te vullen wat je nog moet aflossen.',
  'last payment {month}': 'laatste betaling {month}',
  '{amount} a month': '{amount} per maand',

  // cover.tsx
  'Asked the bank': 'Aangevraagd bij de bank',
  'Bank is on it': 'Bank is ermee bezig',
  Moved: 'Overgeboekt',
  'Covering now': 'Wordt nu aangevuld',
  'Covers on {date}': 'Wordt aangevuld op {date}',
  'Will not fit': 'Past niet',
  Covered: 'Aangevuld',
  'Not covered': 'Niet aangevuld',
  '{amount} missing': '{amount} te weinig',
  '{amount} from {account}': '{amount} van {account}',
  '{amount} from another account': '{amount} van een andere rekening',
  '{amount} in {account}': '{amount} op {account}',
  '{amount} due {date}': '{amount}, wordt betaald op {date}',
  covered: 'aangevuld',
  'not covered': 'niet aangevuld',
  'moved for you': 'voor je overgeboekt',
  'last 90 days': 'laatste 90 dagen',
  '{n} bill will not fit': '{n} betaling past niet',
  '{n} bills will not fit': '{n} betalingen passen niet',
  'Your bills are covered': 'Je betalingen worden aangevuld',
  'More settings ›': 'Meer instellingen ›',
  'A payment ahead is larger than what will be in the account it is taken from.':
    'Een betaling die eraan komt is hoger dan wat er dan op de rekening staat waar die van afgaat.',
  'Money from {account} makes up the difference, so every payment can go through.':
    'Geld van {account} vult het verschil aan, zodat elke betaling kan doorgaan.',
  'Money from another account makes up the difference, so every payment can go through.':
    'Geld van een andere rekening vult het verschil aan, zodat elke betaling kan doorgaan.',
  'Cover from': 'Aanvullen vanaf',
  'Account to cover bills from': 'Rekening om betalingen vanaf aan te vullen',
  'Choose an account…': 'Kies een rekening…',
  'Covering automatically': 'Vult automatisch aan',
  'Cover automatically': 'Automatisch aanvullen',
  'Cover bills automatically': 'Betalingen automatisch aanvullen',
  'Off: you get a push message when a bill does not fit.': 'Uit: je krijgt een pushbericht als een betaling niet past.',
  'Choose the account to take the missing amount from, then switch it on.':
    'Kies de rekening waar het ontbrekende bedrag vanaf mag, en zet het daarna aan.',
  'and {n} more under Preferences': 'en nog {n} onder Voorkeuren',
  "Cover bills that don't fit": 'Betalingen aanvullen die niet passen',
  'When an expected payment is larger than what is in the account it is taken from, the app can ask your bank to move the missing amount from an account you choose. The app does not move money itself: it sends the request and follows what the bank does with it.':
    'Als een verwachte betaling hoger is dan wat er op de rekening staat waar die van afgaat, kan de app je bank vragen het ontbrekende bedrag over te boeken vanaf een rekening die jij kiest. De app boekt zelf geen geld over: de app stuurt het verzoek en volgt wat de bank ermee doet.',
  'How it works': 'Hoe het werkt',
  "A bill won't fit": 'Een betaling past niet',
  'seen on the day': 'gezien op de dag zelf',
  'seen {n} day ahead': '{n} dag vooraf gezien',
  'seen {n} days ahead': '{n} dagen vooraf gezien',
  'Transfer is requested': 'Overboeking wordt aangevraagd',
  'only what is missing': 'alleen wat er ontbreekt',
  'You get a nudge': 'Je krijgt een seintje',
  'nothing to do': 'je hoeft niets te doen',
  'Not possible?': 'Lukt het niet?',
  'a push message, in time to act': 'een pushbericht, op tijd om zelf iets te doen',
  'Cover from this account': 'Aanvullen vanaf deze rekening',
  'Only the missing amount is asked for, and never more than the account holds.':
    'Alleen het ontbrekende bedrag wordt aangevraagd, en nooit meer dan er op de rekening staat.',
  'On: a bill that does not fit is covered without asking.':
    'Aan: een betaling die niet past wordt aangevuld zonder het te vragen.',
  'How far ahead': 'Hoe ver vooruit',
  'A transfer between banks can take a day or two.': 'Een overboeking tussen banken kan een dag of twee duren.',
  'Days ahead': 'Dagen vooraf',
  'On the day itself': 'Op de dag zelf',
  '{n} day before': '{n} dag ervoor',
  '{n} days before': '{n} dagen ervoor',
  'The next {n} days': 'De komende {n} dagen',
  'Every expected payment fits ✌️': 'Elke verwachte betaling past ✌️',
  'What happened': 'Wat er is gebeurd',
  'Want a heads-up when this happens often? A nudge rule can count it: the calculation block "Bills that did not fit" gives the number in a period.':
    'Wil je een seintje als dit vaak gebeurt? Een regel voor seintjes kan het tellen: het rekenblok "Bills that did not fit" geeft het aantal in een periode.',
  'Push messages': 'Pushberichten',
  PFM: 'PFM',
  'push message · now': 'pushbericht · nu',
  'Close this message': 'Dit bericht sluiten',
};
