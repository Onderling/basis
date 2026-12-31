// The circle bot's model route on the phone, read from the build environment once, for the launcher and
// CircleDetailScreen.js. This file only reads the phone's own variables (each named literally, so Expo inlines it);
// what they mean (the defaults, the fallbacks, the one timeout) is decided by the shared circleLlmEnv, the same
// for web.
import { circleLlmEnv } from '../../../../basis/src/v2/circleLlmEnv.js';

const CIRCLE_LLM = circleLlmEnv({
  LLM_BASEURL: process.env.EXPO_PUBLIC_CIRCLE_LLM_BASEURL,
  LLM_MODEL: process.env.EXPO_PUBLIC_CIRCLE_LLM_MODEL,
  LLM_TIMEOUT_MS: process.env.EXPO_PUBLIC_CIRCLE_LLM_TIMEOUT_MS,
  LLM_APIKEY: process.env.EXPO_PUBLIC_CIRCLE_LLM_APIKEY,
  LLM_POLICY: process.env.EXPO_PUBLIC_CIRCLE_LLM_POLICY,
  LLM_APPS: process.env.EXPO_PUBLIC_CIRCLE_LLM_APPS,
  EMBED_BASEURL: process.env.EXPO_PUBLIC_CIRCLE_EMBED_BASEURL,
  EMBED_MODEL: process.env.EXPO_PUBLIC_CIRCLE_EMBED_MODEL,
  EMBED_APIKEY: process.env.EXPO_PUBLIC_CIRCLE_EMBED_APIKEY,
  BOT_NAME: process.env.EXPO_PUBLIC_CIRCLE_BOT_NAME,
});

const CIRCLE_LLM_BASEURL = CIRCLE_LLM.baseUrl;
const CIRCLE_LLM_MODEL = CIRCLE_LLM.model;
const CIRCLE_LLM_TIMEOUT_MS = CIRCLE_LLM.timeoutMs;
const CIRCLE_EMBED_BASEURL = CIRCLE_LLM.embedBaseUrl;
const CIRCLE_EMBED_MODEL = CIRCLE_LLM.embedModel;
const CIRCLE_BOT_NAME = CIRCLE_LLM.botName;
const CIRCLE_LLM_POLICY = CIRCLE_LLM.policy;
const CIRCLE_LLM_APPS = CIRCLE_LLM.apps;

export { CIRCLE_LLM_BASEURL, CIRCLE_LLM_MODEL, CIRCLE_LLM_TIMEOUT_MS, CIRCLE_EMBED_BASEURL, CIRCLE_EMBED_MODEL, CIRCLE_BOT_NAME, CIRCLE_LLM_POLICY, CIRCLE_LLM_APPS };
