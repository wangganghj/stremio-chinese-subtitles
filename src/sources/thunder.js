import { config } from '../config.js';
import { request } from '../http.js';
import { languageFromText } from '../language.js';

// API discovery informed by 91270/MeiamSubtitles; see THIRD_PARTY_NOTICES.md.
const endpoint = 'https://api-shoulei-ssl.xunlei.com/oracle/subtitle';
const chinese = /简体|簡體|繁体|繁體|中文|中英|双语|雙語|Chinese|\b(?:zh|zho|chi|chs|cht)\b/i;

export function resolveThunder(key) {
  const url = new URL(key);
  // A client-controlled subtitle key must never become an arbitrary proxy URL.
  if (url.protocol !== 'https:' || url.hostname !== 'subtitle.v.geilijiasu.com' ||
      url.port || url.username || url.password || url.search || url.hash ||
      !/^\/[a-f\d]{2}\/[a-f\d]{2}\/[a-f\d]{40}\.(srt|ass|ssa|vtt)$/i.test(url.pathname)) {
    throw new Error('无效的迅雷字幕地址');
  }
  return { downloadUrl: url.href, filename: url.pathname.split('/').pop() };
}

export async function searchThunder(query, extra = {}) {
  const name = String(extra.filename || query || '').trim();
  // The API searches release names, not IMDb identifiers.
  if (!name || /^tt\d+(?:\s+S\d+E\d+)?$/i.test(name)) return [];
  const url = new URL(endpoint);
  url.searchParams.set('name', name);
  const data = await (await request(url)).json();
  if (data.code !== 0 || !Array.isArray(data.data)) throw new Error('迅雷字幕搜索返回无效结果');
  const seen = new Set();
  const results = [];
  for (const item of data.data) {
    if (!item || typeof item.name !== 'string' || !item.name.trim() || typeof item.url !== 'string') continue;
    const languages = Array.isArray(item.languages) ? item.languages.filter(x => typeof x === 'string').join(' ') : '';
    const description = `${languages} ${item.name}`;
    if (!chinese.test(description)) continue;
    let resolved;
    try { resolved = resolveThunder(item.url); } catch { continue; }
    if (seen.has(resolved.downloadUrl)) continue;
    seen.add(resolved.downloadUrl);
    const bilingual = chinese.test(languages) && /英语|英語|English|\beng\b/i.test(languages);
    results.push({ source: 'thunder', key: resolved.downloadUrl,
      lang: bilingual ? 'zho' : languageFromText(description),
      title: `${item.name}${languages ? ` | ${languages}` : ''}` });
    if (results.length >= config.limit) break;
  }
  return results;
}
