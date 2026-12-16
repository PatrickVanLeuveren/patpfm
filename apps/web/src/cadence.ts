import { t } from './i18n';

/** How often a recurring payment comes, in words. */
export const CADENCE: Record<string, string> = {
  weekly: t('Weekly'),
  four_weekly: t('Every 4 weeks'),
  monthly: t('Monthly'),
  quarterly: t('Quarterly'),
  half_yearly: t('Half-yearly'),
  yearly: t('Yearly'),
};
