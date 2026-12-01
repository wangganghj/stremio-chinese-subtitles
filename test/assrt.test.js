import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAssrt } from '../src/sources/assrt.js';

test('ASSRT tolerates absent, string and object filelists and uses archive fallback', async (t) => {
  for (const filelist of [undefined, '', 'unavailable', {}, { 0: null }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 0, sub: { subs: [{ filelist, url: 'https://example.com/sub.zip', filename: 'sub.zip' }] } }));
    assert.deepEqual(await resolveAssrt('699371'), { downloadUrl: 'https://example.com/sub.zip', filename: 'sub.zip' });
    t.mock.restoreAll();
  }
});

test('ASSRT selects a downloadable text file from array or keyed object', async (t) => {
  const file = { f: 'sub.ass', url: 'https://example.com/sub.ass' };
  for (const filelist of [[null, { f: 'no-url.srt' }, file], { 0: file }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 0, sub: { subs: [{ filelist }] } }));
    assert.deepEqual(await resolveAssrt('123'), { downloadUrl: file.url, filename: file.f });
    t.mock.restoreAll();
  }
});

test('ASSRT reports missing download URL instead of a TypeError', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 0, sub: { subs: [{ filelist: '' }] } }));
  await assert.rejects(resolveAssrt('123'), /没有返回下载地址/);
});
