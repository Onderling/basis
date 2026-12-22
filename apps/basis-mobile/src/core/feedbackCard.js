/**
 * The build's feedback contact card (`onderling-contact://…`), or null when the build carries none: read once here, for
 * the feedback door (localBuiltins `feedbackCard`) and the contact roster that names that contact "Feedback"
 * (contactsSource.js `loadContactRoster`). Expo inlines `EXPO_PUBLIC_*` only where it is read literally, as here.
 */
export const FEEDBACK_CARD = process.env.EXPO_PUBLIC_SEEDED_CONTACT_CARD ?? null;
