import test from 'node:test';
import assert from 'node:assert/strict';
import { searchThunder, resolveThunder } from '../src/sources/thunder.js';
import { app } from '../src/server.js';

const url = 'https://subtitle.v.geilijiasu.com/65/1B/651BD3AC90285F1CC0AA5466FEF211BD25D2AA93.srt';
const item = { name: 'The.Brutalist.2024.srt', url, languages: ['简体&英语'] };

test('Thunder searches release filename, filters invalid results and deduplicates Chinese subtitles', async (t) => {
  t.mock.method(globalThis, 'fetch', async (requestUrl) => {
    assert.equal(new URL(requestUrl).searchParams.get('name'), 'The.Brutalist.2024.1080p.mkv');
    return Response.json({ code: 0, data: [null, { ...item, url: 'http://127.0.0.1/' }, { ...item, languages: ['English'] }, item, item] });
  });
  const results = await searchThunder('The Brutalist 2024', { filename: 'The.Brutalist.2024.1080p.mkv' });
  assert.equal(results.length, 1);
  assert.equal(results[0].lang, 'zho');
  assert.equal(resolveThunder(results[0].key).downloadUrl, url);
});

test('Thunder skips bare IMDb IDs and reports malformed upstream responses', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('should not fetch'); });
  assert.deepEqual(await searchThunder('tt8999762'), []);
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 0, data: {} }));
  await assert.rejects(searchThunder('The Brutalist'), /无效结果/);
});

test('Thunder rejects arbitrary URLs and non-text files', () => {
  for (const key of ['http://127.0.0.1/private', url.replace('https:', 'http:'), url.replace('.srt', '.zip'), `${url}?target=local`, url.replace('subtitle.v.geilijiasu.com', 'evil.example')]) {
    assert.throws(() => resolveThunder(key));
  }
});

test('Stremio search to Thunder download works when another provider fails', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (requestUrl, options) => {
    const address = String(requestUrl);
    if (address.startsWith(base)) return realFetch(requestUrl, options);
    if (address.startsWith('https://api-shoulei-ssl.xunlei.com/')) return Response.json({ code: 0, data: [item] });
    if (address === url) return new Response('1\n00:00:01,000 --> 00:00:02,000\n你好\n');
    throw new Error('provider unavailable');
  });
  const response = await fetch(`${base}/subtitles/movie/tt8999762/filename=The.Brutalist.2024.mkv.json`);
  const { subtitles } = await response.json();
  assert.equal(subtitles.length, 1);
  assert.equal(subtitles[0].lang, 'zho');
  const download = await fetch(base + new URL(subtitles[0].url).pathname);
  assert.equal(download.status, 200);
  assert.match(await download.text(), /你好/);
  assert.equal(download.headers.get('access-control-allow-origin'), '*');
});
