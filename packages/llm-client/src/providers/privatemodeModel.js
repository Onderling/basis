/**
 * The Privatemode model a route asks for when the person names none. Pure: no node module, so every shell can read
 * it (the settings form's placeholder, the person's own confidential route the phone builds). Moved out of
 * `privatemode.js` (which re-exports it), whose SDK and key file are node only.
 *
 * Measured 2026-10-03 with the assistant eval (72 Dutch/English fixtures through the bot's own door, reasoning low):
 * glm-5.3 70/72, glm-5.3-flash 70/72, gpt-oss-120b 57/72 (it adds only the first of several items, answers English in
 * Dutch, and promised a reminder the bot cannot send). Kimi, the earlier default, was retired by Privatemode
 * (v1.58.0, 2026-10). So the default is glm-5.3, with glm-5.3-flash as the fallback (`assistant.fallbackModel`).
 */
export const PRIVATEMODE_DEFAULT_MODEL = 'glm-5.3';
