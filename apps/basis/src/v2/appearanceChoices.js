/**
 * The Appearance page's short choices, declared once for both shells: what a person can pick for the display theme and
 * the app's language, each with the locale key of its words. Both shells paint them with the short choice part
 * (src/v2/uiParts.js `SHORT_CHOICE_LOOK`; web/v2/uiParts.js `shortChoice`, the phone's Parts.js `ShortChoice`).
 */

/** The display theme, least to most specific. `system` follows the device (the stored choice is removed). */
export const THEME_CHOICES = Object.freeze([
  Object.freeze({ value: 'system', labelKey: 'circle.mydata.theme_system' }),
  Object.freeze({ value: 'light', labelKey: 'circle.mydata.theme_light' }),
  Object.freeze({ value: 'dark', labelKey: 'circle.mydata.theme_dark' }),
]);

/** The app's language: each named in its own language, so a person finds theirs whatever the app speaks now. */
export const APP_LANGUAGE_CHOICES = Object.freeze([
  Object.freeze({ value: 'nl', labelKey: 'circle.mydata.language_name_nl' }),
  Object.freeze({ value: 'en', labelKey: 'circle.mydata.language_name_en' }),
]);

/** Choices with their words, the shape the short choice part takes. */
export function choiceOptions(choices, t) {
  return choices.map((c) => ({ value: c.value, label: t(c.labelKey) }));
}
