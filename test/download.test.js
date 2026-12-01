import test from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import { fetchSubtitle, requireSrt } from '../src/subtitle.js';
import { resolveZimuku } from '../src/sources/zimuku.js';
import { app } from '../src/server.js';

const srt = '1\n00:00:01,000 --> 00:00:03,000\n你好\n123\n';

test('download validates actual subtitle bytes and preserves numeric dialogue', async (t) => {
  for (const encoding of ['utf8', 'utf16-le', 'gb18030']) {
    const bytes = iconv.encode(srt, encoding, { addBOM: encoding === 'utf16-le' });
    t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
    assert.equal((await fetchSubtitle({ downloadUrl: 'https://example.com/sub.srt' })).body, srt);
    t.mock.restoreAll();
  }
  assert.throws(() => requireSrt('', 'srt'), /没有有效字幕/);
});

test('rejects challenge pages, JSON errors and invalid text instead of successful empty SRT', async (t) => {
  for (const [body, type] of [['<html>Verify</html>', 'text/html'], ['{"error":"blocked"}', 'application/json'], ['not a subtitle', 'text/plain'], ['<html>Verify</html>', 'application/octet-stream']]) {
    t.mock.method(globalThis, 'fetch', async () => new Response(body, { headers: { 'content-type': type } }));
    await assert.rejects(fetchSubtitle({ downloadUrl: 'https://example.com/sub.srt' }), /网页或错误|没有有效字幕/);
    t.mock.restoreAll();
  }
});

test('Zimuku follows the download selection page and does not use anchor text as filename', async (t) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url));
    return new Response(urls.length === 1 ? '<a href="/dld/123.html">下载字幕</a>' : '<a href="https://files.example/download/123">电信下载</a>');
  });
  assert.deepEqual(await resolveZimuku('https://zimuku.org/detail/123.html'), { downloadUrl: 'https://files.example/download/123' });
  assert.deepEqual(urls, ['https://zimuku.org/detail/123.html', 'https://zimuku.org/dld/123.html']);
});

test('HTTP subtitle endpoint returns usable SRT or uncached text error with CORS', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const realFetch = globalThis.fetch;
  let payload = srt;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).startsWith('http://127.0.0.1:')) return realFetch(url, options);
    if (String(url).startsWith('https://api.assrt.net/')) return Response.json({ status: 0, sub: { subs: [{ filelist: [{ f: 'test.srt', url: 'https://files.example/test.srt' }] }] } });
    return new Response(payload);
  });
  const url = `http://127.0.0.1:${server.address().port}/subtitle/assrt/MTIz.srt`;
  const success = await fetch(url);
  assert.equal(success.status, 200);
  assert.equal(success.headers.get('access-control-allow-origin'), '*');
  assert.equal(await success.text(), srt);
  payload = '<html>Challenge</html>';
  const failure = await fetch(url);
  assert.equal(failure.status, 502);
  assert.equal(failure.headers.get('cache-control'), 'no-store');
  assert.match(await failure.text(), /Subtitle unavailable/);
});

 test('extracts and validates a ZIP subtitle even with a download-page filename', async (t) => {
  const zip = Buffer.from('UEsDBBQAAAAAAPhYgV1A8UNvKwAAACsAAAAMAAAAc3VidGl0bGUuc3J0MQowMDowMDowMSwwMDAgLS0+IDAwOjAwOjAzLDAwMArkvaDlpb0KMTIzClBLAQIUAxQAAAAAAPhYgV1A8UNvKwAAACsAAAAMAAAAAAAAAAAAAACAAQAAAABzdWJ0aXRsZS5zcnRQSwUGAAAAAAEAAQA6AAAAVQAAAAAA', 'base64');
  t.mock.method(globalThis, 'fetch', async () => new Response(zip, { headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="subtitle.zip"' } }));
  assert.equal((await fetchSubtitle({ downloadUrl: 'https://example.com/download/123', filename: '下载字幕' })).body, srt);
});
