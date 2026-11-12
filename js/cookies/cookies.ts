import { debugMode } from 'external/dev_april_corgi+/js/common/debug';
import type {} from 'external/dev_april_corgi+/js/server/ssr_aware';

// A cookie rather than local storage so that the server render comes up the same way the client
// does.
const PREFERENCES_COOKIE = 'preferences';

/**
 * Returns the fields stored with updatePreferences, read from the request during a server render.
 * Each reader checks the type of its own field, because an older client or the user may have
 * written anything.
 */
export function readPreferences(): {[key: string]: unknown} {
  const raw = readCookie(PREFERENCES_COOKIE);
  if (!raw) {
    return {};
  }

  // A cookie the user mangled shouldn't break the page, so start over from the defaults.
  try {
    const parsed = JSON.parse(decodeURIComponent(raw));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Merges fields into the stored preferences. */
export function updatePreferences(changes: {[key: string]: unknown}): void {
  writeCookie(
      PREFERENCES_COOKIE, encodeURIComponent(JSON.stringify({...readPreferences(), ...changes})));
}

function readCookie(name: string): string|undefined {
  return (window.SERVER_SIDE_RENDER?.cookies() ?? window.document?.cookie)
      ?.split('; ')
      ?.find(c => c.startsWith(`${name}=`))
      ?.substring(name.length + 1);
}

function writeCookie(name: string, value: string): void {
  const secure = debugMode() ? '' : '; Secure';
  // A year, so that it outlives the browser session. Lax rather than Strict because the server
  // render reads these, and a Strict cookie is left off a navigation from another site, so the
  // server and the client would render different trees.
  document.cookie = `${name}=${value}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
}
