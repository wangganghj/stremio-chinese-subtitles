import * as cheerio from 'cheerio';
import { config } from '../config.js';
import { firstWorking, request } from '../http.js';
import { isTextSubtitle, languageFromText } from '../language.js';

export async function searchZimuku(query) {
  const { base, response } = await firstWorking(config.zimukuBases, () => `/search?q=${encodeURIComponent(query)}`);
  const $ = cheerio.load(await response.text());
  const results = [];
  $('a[href*="/detail/"], a[href*="/subs/"]').each((_, node) => {
    const href = $(node).attr('href');
    const title = $(node).text().replace(/\s+/g, ' ').trim();
    if (!href || !title || results.some((x) => x.key === new URL(href, base).href)) return;
    const context = $(node).closest('tr,li,.item,.media').text();
    if (context && !isTextSubtitle(context)) return;
    results.push({ source: 'zimuku', key: new URL(href, base).href, lang: languageFromText(context), title });
  });
  return results.slice(0, config.limit);
}

export async function resolveZimuku(detailUrl) {
  const response = await request(detailUrl);
  const $ = cheerio.load(await response.text());
  const link = $('a[href*="/dld/"], a[href*="download"], a[href$=".srt"], a[href$=".ass"], a[href$=".zip"]').first();
  if (!link.length) throw new Error('字幕库详情页未找到下载链接（可能被防火墙拦截或需要验证）');
  let downloadUrl = new URL(link.attr('href'), response.url || detailUrl).href;
  // /dld/ is a download selection page, not the subtitle bytes.
  if (new URL(downloadUrl).pathname.includes('/dld/')) {
    const page = await request(downloadUrl, { headers: { referer: detailUrl } });
    const selection = cheerio.load(await page.text());
    const direct = selection('a[href*="/download/"], a[href$=".srt"], a[href$=".ass"], a[href$=".ssa"], a[href$=".vtt"], a[href$=".zip"]').first();
    if (!direct.length) throw new Error('字幕库下载页没有文件链接，可能需要人机验证');
    downloadUrl = new URL(direct.attr('href'), page.url || downloadUrl).href;
  }
  // Anchor labels such as “下载字幕” are not filenames.
  return { downloadUrl };
}
