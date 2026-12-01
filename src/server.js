import express from 'express';
import { config } from './config.js';
import { parseExtra, queryFromRequest } from './query.js';
import { searchAssrt, resolveAssrt } from './sources/assrt.js';
import { searchZimuku, resolveZimuku } from './sources/zimuku.js';
import { searchThunder, resolveThunder } from './sources/thunder.js';
import { pathToFileURL } from 'node:url';
import { fetchSubtitle, requireSrt } from './subtitle.js';

export const app = express();
const manifest = {
  id: 'community.chinese.multi-subtitles',
  version: '0.1.5',
  name: '中文多站字幕',
  description: '聚合迅雷、ASSRT 和字幕库的简体、繁体及双语字幕',
  resources: [{ name: 'subtitles', types: ['movie', 'series'], idPrefixes: ['tt'] }],
  types: ['movie', 'series'],
  catalogs: [],
  idPrefixes: ['tt']
};

// Stremio clients may load remote addons from a browser/WebView origin.
// Every addon route therefore needs permissive CORS headers.
app.use((_req, res, next) => {
  res.set({
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,HEAD,OPTIONS',
    'access-control-allow-headers': '*'
  });
  next();
});

app.options(/.*/, (_req, res) => res.sendStatus(204));

app.get('/manifest.json', (_req, res) => res.json(manifest));

async function subtitlesHandler(req, res) {
  const extra = parseExtra(req.params.extra);
  const query = queryFromRequest(req.params.id, extra);
  const settled = await Promise.allSettled([searchThunder(query, extra), searchAssrt(query), searchZimuku(query)]);
  const sourceNames = ['thunder', 'assrt', 'zimuku'];
  settled.forEach((result, index) => {
    if (result.status === 'rejected') console.warn(`[${sourceNames[index]}] ${query}: ${result.reason?.message || result.reason}`);
  });
  const results = settled.flatMap((x) => x.status === 'fulfilled' ? x.value : []);
  const subtitles = results.map((item, index) => ({
    id: `${item.source}-${index}-${Buffer.from(item.key).toString('base64url')}`,
    lang: item.lang,
    url: `${config.publicUrl}/subtitle/${item.source}/${Buffer.from(item.key).toString('base64url')}.srt`,
    name: `[${item.source.toUpperCase()}] ${item.title}`
  }));
  res.set('cache-control', 'public, max-age=300').json({ subtitles });
}

app.get('/subtitles/:type/:id/:extra.json', subtitlesHandler);
app.get('/subtitles/:type/:id.json', subtitlesHandler);

app.get('/subtitle/:source/:key.:ext', async (req, res, next) => {
  try {
    const key = Buffer.from(req.params.key, 'base64url').toString();
    const resolved = req.params.source === 'assrt' ? await resolveAssrt(key)
      : req.params.source === 'zimuku' ? await resolveZimuku(key)
      : req.params.source === 'thunder' ? resolveThunder(key)
      : null;
    if (!resolved) return res.status(404).send('Unknown source');
    const subtitle = resolved.body !== undefined ? resolved : await fetchSubtitle(resolved);
    const body = requireSrt(subtitle.body, subtitle.extension);
    res.set({
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=86400'
    }).send(body);
  } catch (error) { next(error); }
});

app.get('/', (_req, res) => res.type('html').send(`<meta charset="utf-8"><h1>${manifest.name}</h1><p>安装地址：<a href="${config.publicUrl}/manifest.json">${config.publicUrl}/manifest.json</a></p><p>ASSRT：${config.assrtToken ? '已配置' : '未配置 Token'}；迅雷：已启用（无需 Token）；字幕库：已启用</p>`));
app.use((error, req, res, _next) => {
  console.error(`[request] ${req.path}: ${error.message}`);
  if (req.path.startsWith('/subtitle/')) {
    // Older Stremio local servers may JSON-decode an error response and then
    // crash when treating that object as subtitle bytes. Always return text.
    res.set('cache-control', 'no-store');
    return res.status(502).type('text/plain').send(`Subtitle unavailable: ${error.message}`);
  }
  return res.status(502).json({ error: error.message });
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  app.listen(config.port, () => console.log(`Stremio addon: ${config.publicUrl}/manifest.json`));
}
