/**
 * The Dutch texts of the backend: the English text as the code has it, and what it is in Dutch.
 * One file per part of the app; add a file to `PARTS` when a part gets one.
 */
import { common, pots } from './common.js';
import { pots } from './pots.js';

/** The texts per part. The same English text in two parts has the same Dutch one. */
export const PARTS: Record<string, Record<string, string>> = { common, pots };
export const NL: Record<string, string> = Object.assign({}, ...Object.values(PARTS));
