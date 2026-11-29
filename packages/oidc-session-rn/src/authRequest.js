/**
 * The authorization request the sign-in hook hands to expo-auth-session's `useAuthRequest`. Pure, so it is tested
 * without React or Expo. `responseType` is passed in because the enum lives in expo-auth-session.
 *
 * `prompt: 'consent'` goes with `offline_access`: OpenID Connect providers ignore offline access without it, and then
 * no refresh token is issued, so the sign-in dies with its first access token (a phone signed in on day one could not
 * reach its pod after a cold start on day two).
 */
export function authRequestConfig({ clientId, scopes, redirectUri, responseType = 'code' }) {
  const config = {
    clientId,
    scopes,
    redirectUri,
    responseType,
    usePKCE:             true,
    codeChallengeMethod: 'S256',
  };
  if (Array.isArray(scopes) && scopes.includes('offline_access')) config.prompt = 'consent';
  return config;
}
