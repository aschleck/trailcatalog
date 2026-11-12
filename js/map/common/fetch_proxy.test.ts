import { proxyFetches } from './fetch_proxy';

test('sends https fetches through the prefix and leaves the rest alone', async () => {
  const fetched: string[] = [];
  globalThis.fetch = (input => {
    fetched.push(String(input));
    return Promise.resolve({} as Response);
  }) as typeof fetch;
  proxyFetches('http://localhost/proxy/');

  await fetch('https://tiles.example.com/1/2/3.webp?key=k');
  await fetch(new URL('https://stac.example.com/search'));
  await fetch('/api/data');

  expect(fetched).toEqual([
    'http://localhost/proxy/tiles.example.com/1/2/3.webp?key=k',
    'http://localhost/proxy/stac.example.com/search',
    '/api/data',
  ]);
});
