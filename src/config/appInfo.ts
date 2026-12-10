export const APP_VERSION = '2.0.0';

const APP_BUILD_DATE = new Date(`${__APP_BUILD_DATE__}T12:00:00`);

export const APP_BUILD_DATE_LABEL = APP_BUILD_DATE.toLocaleDateString('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
