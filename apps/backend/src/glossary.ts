/**
 * What a term means, in a few sentences: the same text where Ask answers "what is …" and behind
 * the ? next to the term on a screen. `id` is how a screen names it, `topic` how a sentence does
 * and `words` how a question does.
 */
export const GLOSSARY: {
  id: string;
  name: string;
  topic: string;
  words: string[];
  text: string;
  link?: { label: string; href: string };
}[] = [
  {
    id: 'free-to-spend',
    name: 'Free to spend',
    topic: 'free to spend',
    words: ['free to spend', 'left to spend'],
    text: 'Free to spend is what you can spend until your next income without touching anything that is already spoken for. It starts from your balance, adds the income still expected, and takes off the payments still to come, what you set aside for goals and yearly bills, and your safety buffer.',
    link: { label: 'See how yours adds up', href: '#home' },
  },
  {
    id: 'direct-debit',
    name: 'A direct debit',
    topic: 'a direct debit',
    words: ['direct debit', 'direct debits', 'incasso'],
    text: 'A direct debit is a payment a company takes from your account itself, because you gave it permission once: rent, energy, a subscription. You do not have to do anything, but the money has to be there on the day. If one was taken wrongly, your bank can pay it back within eight weeks.',
    link: { label: 'See your recurring payments', href: '#recurring' },
  },
  {
    id: 'buffer',
    name: 'A buffer',
    topic: 'a buffer',
    words: ['buffer', 'safety buffer', 'emergency fund'],
    text: 'A buffer is money you keep aside for what you cannot plan: a broken phone, a bill that is higher than expected, a month with less income. The app keeps your safety buffer out of free to spend, so you do not spend it by accident. A common aim is to work towards three months of fixed costs.',
    link: { label: 'Set your buffer', href: '#preferences' },
  },
  {
    id: 'financial-month',
    name: 'The financial month',
    topic: 'the financial month',
    words: ['financial month', 'money month'],
    text: 'Your financial month runs from one income to the next, for example from the 24th to the 23rd, instead of from the 1st. Budgets and free to spend follow it, because that is how your money really comes and goes. The app finds the day from your income; you can also set it yourself.',
    link: { label: 'See or change it', href: '#preferences' },
  },
  {
    id: 'fixed-costs',
    name: 'Fixed costs',
    topic: 'fixed costs',
    words: ['fixed costs', 'fixed cost', 'recurring payment', 'recurring payments'],
    text: 'Fixed costs are the payments that come back by themselves: rent, energy, insurance, phone, subscriptions. The app recognises them from your transactions as recurring patterns and counts them in before they are paid, so free to spend already knows about them.',
    link: { label: 'See yours', href: '#recurring' },
  },
  {
    id: 'interest',
    name: 'Interest on a debt',
    topic: 'interest on a debt',
    words: [
      'interest on debt',
      'interest on a debt',
      'interest on a loan',
      'interest on my loan',
      'debt interest',
      'interest',
    ],
    text: 'Interest is what borrowing costs: a percentage a year of what you still owe. Of each monthly payment a part is interest and the rest pays off the debt, so the longer a debt runs, the more it costs in all. Paying off extra on the debt with the highest rate saves the most.',
    link: { label: 'See your loans', href: '#recurring' },
  },
  {
    id: 'set-aside',
    name: 'Setting aside for yearly bills',
    topic: 'setting aside for yearly bills',
    words: ['set aside', 'setting aside', 'yearly bills', 'bill smoothing', 'smooth'],
    text: 'Bills that come once a year or a quarter, such as insurance or a tax, can be spread over the months: you put a fixed amount aside each month, and the money is there when the bill comes. The app keeps that amount out of free to spend.',
    link: { label: 'Switch it on under Goals', href: '#goals' },
  },
  {
    id: 'overdraft',
    name: 'An overdraft',
    topic: 'an overdraft',
    words: ['overdraft', 'being in the red', 'in the red'],
    text: 'An overdraft is a balance below zero: you spend money of the bank. It is a loan with a high interest rate, charged for each day you are below zero. The outlook warns you ahead when a payment will not fit, so you can move money in time.',
    link: { label: 'See your outlook', href: '#outlook' },
  },
];
