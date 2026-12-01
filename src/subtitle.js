import path from 'node:path';
import iconv from 'iconv-lite';
import unzipper from 'unzipper';
import { request } from './http.js';
import { normalizeToSrt } from './normalize.js';

const supported = /\.(srt|ass|ssa|vtt)$/i;

function decode(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return iconv.decode(buffer, 'utf16-le').replace(/^\uFEFF/, '');
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return iconv.decode(buffer, 'utf16-be').replace(/^\uFEFF/, '');
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) return iconv.decode(buffer.subarray(3), 'utf8').replace(/^\uFEFF/, '');
  const utf8 = iconv.decode(buffer, 'utf8');
  const decoded = utf8.includes('\uFFFD') ? iconv.decode(buffer, 'gb18030') : utf8;
  return decoded.replace(/^\uFEFF/, '');
}

export async function fetchSubtitle({ downloadUrl, filename }) {
  const response = await request(downloadUrl, { headers: { referer: new URL(downloadUrl).origin } });
  const buffer = Buffer.from(await response.arrayBuffer());
  const disposition = response.headers.get('content-disposition') || '';
  const actualName = decodeURIComponent(disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)/i)?.[1] || '') || filename || new URL(response.url || downloadUrl).pathname;
  const type = response.headers.get('content-type') || '';
  if (/text\/html|application\/(?:json|xhtml\+xml)/i.test(type) || /^\s*(?:<!doctype html|<html|<head|<body)/i.test(decode(buffer.subarray(0, 512)))) {
    throw new Error('字幕源返回了网页或错误信息，而不是字幕文件（可能需要登录或人机验证）');
  }
  if (/zip/i.test(type) || /\.zip$/i.test(actualName) || buffer.subarray(0, 2).equals(Buffer.from('PK'))) {
    const archive = await unzipper.Open.buffer(buffer);
    const entry = archive.files.filter((x) => supported.test(x.path) && x.type === 'File').sort((a, b) => a.path.length - b.path.length)[0];
    if (!entry) throw new Error('ZIP 内没有 Stremio 支持的文本字幕');
    const rawExt = path.extname(entry.path).slice(1).toLowerCase();
    const rawBody = decode(await entry.buffer());
    return { body: requireSrt(rawBody, rawExt), extension: 'srt' };
  }
  if (/\.(rar|7z)$/i.test(actualName) || buffer.subarray(0, 4).toString('hex') === '52617221') {
    throw new Error('当前仅能自动解压 ZIP；该字幕站返回了 RAR/7z');
  }
  const rawExt = path.extname(actualName).slice(1).toLowerCase() || 'srt';
  const rawBody = decode(buffer);
  return { body: requireSrt(rawBody, rawExt), extension: 'srt' };
}

export function requireSrt(body, extension) {
  const srt = normalizeToSrt(body, extension);
  if (!srt.trim()) throw new Error('下载内容中没有有效字幕时间轴');
  return srt;
}
