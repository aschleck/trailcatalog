// Empty unless an embedder fetches https URLs itself, see proxyFetches
let proxyPrefix = '';

/**
 * Sends every https fetch in this global scope through prefix, so that https://<host>/<path>
 * becomes <prefix><host>/<path>. Each worker has its own fetch, so call it before any worker
 * starts, because ClientPool copies the prefix into each worker as it starts it.
 */
export function proxyFetches(prefix: string): void {
  proxyPrefix = prefix;
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => original(route(input), init);
}

export function getProxyPrefix(): string {
  return proxyPrefix;
}

function route(input: RequestInfo|URL): RequestInfo|URL {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith('https://')) {
    return input;
  }
  const routed = proxyPrefix + url.substring('https://'.length);
  return typeof input === 'string' || input instanceof URL ? routed : new Request(routed, input);
}
