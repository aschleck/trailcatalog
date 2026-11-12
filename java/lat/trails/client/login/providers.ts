export type ProviderName = 'apple'|'google'|'osm';

interface ProviderIdentity {
  issuer: string;
  label: string;
  // under /static
  logo: string;
}

// In the order we list them
export const PROVIDER_IDENTITIES: {[name in ProviderName]: ProviderIdentity} = {
  apple: {issuer: 'https://appleid.apple.com', label: 'Apple', logo: 'apple_logo.svg'},
  google: {issuer: 'https://accounts.google.com', label: 'Google', logo: 'google_logo.svg'},
  osm: {issuer: 'https://www.openstreetmap.org', label: 'OpenStreetMap', logo: 'osm_logo.svg'},
};

// Kept so that only the first login dialog waits on the network, and dropped on failure so the
// next one tries again
let configured: Promise<ProviderName[]>|undefined;

/** Returns the providers the server has credentials for. */
export function getConfiguredProviders(): Promise<ProviderName[]> {
  configured ??= fetch('/login/providers')
      .then(response => {
        if (!response.ok) {
          throw new Error(`Unable to list login providers: ${response.status}`);
        }
        return response.json() as Promise<ProviderName[]>;
      })
      .catch(e => {
        configured = undefined;
        throw e;
      });
  return configured;
}

export function getProviderLabel(issuer: string): string {
  return Object.values(PROVIDER_IDENTITIES).find(p => p.issuer === issuer)?.label ?? issuer;
}
