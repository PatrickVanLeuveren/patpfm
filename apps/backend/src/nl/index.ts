/**
 * The Dutch texts of the backend: the English text as the code has it, and what it is in Dutch.
 * One file per part of the app; add a file to `PARTS` when a part gets one.
 */
import { answers } from './answers.js';
import { common } from './common.js';
import { contract } from './contract.js';
import { experience } from './experience.js';
import { money } from './money.js';
import { nudges } from './nudges.js';
import { pots } from './pots.js';

/** The texts per part. The same English text in two parts has the same Dutch one. */
export const PARTS: Record<string, Record<string, string>> = {
  answers,
  common,
  contract,
  experience,
  money,
  nudges,
  pots,
};
export const NL: Record<string, string> = Object.assign({}, ...Object.values(PARTS));
