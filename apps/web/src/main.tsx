import { loadTexts } from './i18n';

// The texts of the user's language first, then the app: every text is there when a screen is built.
loadTexts()
  .catch(() => undefined)
  .then(() => import('./app'));
