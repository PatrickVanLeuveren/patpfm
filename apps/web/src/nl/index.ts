/**
 * The Dutch texts of the web app: the English text as the code has it, and what it is in Dutch.
 * One file per part of the app; add a file to `PARTS` when a part gets one.
 */
import { activity } from './activity';
import { app } from './app';
import { comingup } from './comingup';
import { common } from './common';
import { experience } from './experience';
import { goals } from './goals';
import { more } from './more';
import { mortgage } from './mortgage';
import { nudges } from './nudges';
import { outlook } from './outlook';
import { pages } from './pages';
import { pay } from './pay';
import { pots } from './pots';
import { products } from './products';
import { sharedview } from './sharedview';
import { subscriptions } from './subscriptions';

/** The texts per part. The same English text in two parts has the same Dutch one. */
export const PARTS: Record<string, Record<string, string>> = {
  activity,
  app,
  comingup,
  common,
  experience,
  goals,
  more,
  mortgage,
  nudges,
  outlook,
  pages,
  pay,
  pots,
  products,
  sharedview,
  subscriptions,
};
export const NL: Record<string, string> = Object.assign({}, ...Object.values(PARTS));
