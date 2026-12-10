const { app, BrowserWindow, ipcMain, dialog, shell, session, net, protocol } = require('electron');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const isDev = process.argv.includes('--dev');

// anexo://<arquivo> serve imagens da pasta de anexos para a página (só leitura)
// tiles://osm/z/x/y.png serve blocos do mapa do OpenStreetMap, baixados aqui (com identificação do app) e guardados em cache
protocol.registerSchemesAsPrivileged([
  { scheme: 'anexo', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'tiles', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// campos de data/hora em formato brasileiro (dd/mm/aaaa)
app.commandLine.appendSwitch('lang', 'pt-BR');
const DEV_URL = 'http://localhost:5173';

const dataFile = () => path.join(app.getPath('userData'), 'dados.json');

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content, 'utf-8');
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  fs.renameSync(tmp, file);
}

ipcMain.handle('data:load', () => {
  const file = dataFile();
  for (const f of [file, file + '.bak']) {
    try {
      if (fs.existsSync(f)) {
        const txt = fs.readFileSync(f, 'utf-8');
        JSON.parse(txt);
        return txt;
      }
    } catch {
      /* arquivo corrompido: tenta o backup */
    }
  }
  return null;
});

ipcMain.handle('data:save', (_e, json) => {
  if (typeof json !== 'string') throw new Error('payload inválido');
  JSON.parse(json);
  writeAtomic(dataFile(), json);
});

ipcMain.handle('data:path', () => dataFile());

ipcMain.handle('data:export', async (e, json) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Exportar dados',
    defaultPath: `atlas-viagens-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, json, 'utf-8');
  return true;
});

ipcMain.handle('data:import', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Importar dados',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePaths[0]) return null;
  return fs.readFileSync(filePaths[0], 'utf-8');
});

// ── Anexos (PDFs das reservas) ──
// Os arquivos escolhidos são copiados para <userData>/anexos com um nome gerado,
// então o anexo continua funcionando mesmo se o original for apagado ou movido.
const attachDir = () => path.join(app.getPath('userData'), 'anexos');
const SAFE_FILE = /^[0-9a-f-]{36}\.(pdf|png|jpe?g|webp|gif)$/i;
const KINDS = {
  doc: { name: 'PDF ou imagem', ext: ['pdf', 'png', 'jpg', 'jpeg'] },
  image: { name: 'Imagem', ext: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
};

ipcMain.handle('attach:pick', async (e, kind) => {
  const k = KINDS[kind] ?? KINDS.doc;
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: kind === 'image' ? 'Escolher imagem' : 'Anexar comprovante',
    properties: kind === 'image' ? ['openFile'] : ['openFile', 'multiSelections'],
    filters: [{ name: k.name, extensions: k.ext }],
  });
  if (canceled) return [];
  fs.mkdirSync(attachDir(), { recursive: true });
  const out = [];
  for (const src of filePaths) {
    const ext = path.extname(src).toLowerCase();
    if (!k.ext.includes(ext.slice(1))) continue;
    const id = crypto.randomUUID();
    const file = id + ext;
    fs.copyFileSync(src, path.join(attachDir(), file));
    out.push({ id, name: path.basename(src), file });
  }
  return out;
});

ipcMain.handle('attach:open', async (_e, file) => {
  if (typeof file !== 'string' || !SAFE_FILE.test(file)) return 'arquivo inválido';
  const full = path.join(attachDir(), file);
  if (!fs.existsSync(full)) return 'arquivo não encontrado';
  return shell.openPath(full); // '' = sucesso
});

// Lê um PDF anexado (para a miniatura da primeira página)
ipcMain.handle('attach:read', async (_e, file) => {
  if (typeof file !== 'string' || !SAFE_FILE.test(file) || !file.toLowerCase().endsWith('.pdf')) return null;
  const full = path.join(attachDir(), file);
  if (!fs.existsSync(full) || fs.statSync(full).size > 40 * 1024 * 1024) return null;
  return new Uint8Array(await fs.promises.readFile(full));
});

// Pacote para a versão de celular: dados + todos os anexos (em base64) num .json só
ipcMain.handle('data:exportMobile', async (e, json) => {
  if (typeof json !== 'string') throw new Error('payload inválido');
  const dados = JSON.parse(json);
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Gerar pacote para o celular',
    defaultPath: `atlas-celular-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePath) return false;
  const anexos = {};
  if (fs.existsSync(attachDir())) {
    for (const f of fs.readdirSync(attachDir())) {
      if (SAFE_FILE.test(f)) anexos[f] = fs.readFileSync(path.join(attachDir(), f)).toString('base64');
    }
  }
  const pkg = { formato: 'atlas-viagens-pacote', versao: 1, criadoEm: new Date().toISOString(), dados, anexos };
  fs.writeFileSync(filePath, JSON.stringify(pkg), 'utf-8');
  return true;
});

// Apaga anexos que não são mais usados por nenhuma reserva
ipcMain.handle('attach:gc', (_e, used) => {
  if (!Array.isArray(used) || !fs.existsSync(attachDir())) return 0;
  const keep = new Set(used.filter((f) => typeof f === 'string'));
  let removed = 0;
  for (const f of fs.readdirSync(attachDir())) {
    if (SAFE_FILE.test(f) && !keep.has(f)) {
      fs.rmSync(path.join(attachDir(), f), { force: true });
      removed++;
    }
  }
  return removed;
});

// ── Busca de imagens no Wikimedia Commons ──
// Só o texto da busca sai do computador. As imagens vêm dos servidores de arquivos do Wikimedia.
const IMG_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
const UA = { 'User-Agent': 'AtlasDeViagens/0.1 (aplicativo desktop pessoal)' };
const IMG_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const stripHtml = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const imgCache = new Map();

async function commonsSearch(q) {
  const url =
    'https://commons.wikimedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      format: 'json',
      generator: 'search',
      gsrsearch: `${q} filetype:bitmap`,
      gsrnamespace: '6',
      gsrlimit: '12',
      prop: 'imageinfo',
      iiprop: 'url|extmetadata|size',
      iiurlwidth: '1280',
    });
  const res = await net.fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return Object.values(json?.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => {
      const ii = p.imageinfo?.[0];
      if (!ii?.thumburl || (ii.width && ii.width < 300)) return null;
      const meta = ii.extmetadata ?? {};
      return {
        title: String(p.title || '').replace(/^File:/, '').replace(/\.[a-z]+$/i, ''),
        full: ii.thumburl,
        // miniatura menor pelo padrão de URL do Wikimedia (/1280px- → /330px-)
        thumb: ii.thumburl.replace(/\/\d+px-/, '/330px-'),
        author: stripHtml(meta.Artist?.value).slice(0, 80),
        license: stripHtml(meta.LicenseShortName?.value),
        page: ii.descriptionurl,
      };
    })
    .filter(Boolean);
}

ipcMain.handle('img:search', async (_e, query, fallback) => {
  const q = typeof query === 'string' ? query.trim().slice(0, 120) : '';
  if (q.length < 3) return [];
  const key = q.toLowerCase();
  if (imgCache.has(key)) return imgCache.get(key);
  let out = await commonsSearch(q);
  // com poucos resultados, tenta só o nome da atividade (sem a cidade)
  const fb = typeof fallback === 'string' ? fallback.trim().slice(0, 120) : '';
  if (out.length < 4 && fb.length >= 3 && fb.toLowerCase() !== key) {
    const seen = new Set(out.map((r) => r.full));
    out = [...out, ...(await commonsSearch(fb)).filter((r) => !seen.has(r.full))];
  }
  out = out.slice(0, 8);
  imgCache.set(key, out);
  return out;
});

ipcMain.handle('img:download', async (_e, url, title) => {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error('endereço inválido');
  }
  if (u.protocol !== 'https:' || !IMG_HOSTS.has(u.hostname)) throw new Error('origem não permitida');
  const res = await net.fetch(u.toString(), { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  const ext = IMG_EXT[type];
  if (!ext) throw new Error('o arquivo não é uma imagem');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 15 * 1024 * 1024) throw new Error('imagem grande demais');
  fs.mkdirSync(attachDir(), { recursive: true });
  const id = crypto.randomUUID();
  const file = id + ext;
  fs.writeFileSync(path.join(attachDir(), file), buf);
  const name = `${String(title || 'imagem').replace(/[\\/:*?"<>|]/g, '').slice(0, 80)} (Wikimedia Commons)${ext}`;
  return { id, name, file };
});

// ── Busca de lugares no OpenStreetMap (Nominatim) ──
// Política de uso: identificar o app e no máximo 1 requisição por segundo.
const geoCache = new Map();
let lastGeoRequest = 0;

ipcMain.handle('geo:search', async (_e, query) => {
  if (typeof query !== 'string') return [];
  const q = query.trim().slice(0, 100);
  if (q.length < 3) return [];
  const key = q.toLowerCase();
  if (geoCache.has(key)) return geoCache.get(key);

  const wait = lastGeoRequest + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGeoRequest = Date.now();

  const url =
    'https://nominatim.openstreetmap.org/search?' +
    new URLSearchParams({
      q,
      format: 'jsonv2',
      addressdetails: '1',
      limit: '8',
      featureType: 'settlement',
      'accept-language': 'pt-BR,pt',
    });
  const res = await net.fetch(url, {
    headers: { 'User-Agent': 'AtlasDeViagens/0.1 (aplicativo desktop pessoal)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const out = (Array.isArray(json) ? json : [])
    .map((r) => {
      const a = r.address || {};
      return {
        name: r.name || String(r.display_name || '').split(',')[0],
        region: a.state || a.region || a.county || '',
        country: a.country || '',
        lat: Number(r.lat),
        lon: Number(r.lon),
      };
    })
    .filter((r) => r.name && Number.isFinite(r.lat) && Number.isFinite(r.lon));
  geoCache.set(key, out);
  return out;
});

// Lugares (pontos turísticos, endereços) perto de uma cidade, para o mapa do dia
const poiCache = new Map();
ipcMain.handle('geo:poi', async (_e, query, lat, lon) => {
  if (typeof query !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  const q = query.trim().slice(0, 120);
  if (q.length < 2) return [];
  const key = `${q.toLowerCase()}|${lat.toFixed(2)}|${lon.toFixed(2)}`;
  if (poiCache.has(key)) return poiCache.get(key);

  const wait = lastGeoRequest + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGeoRequest = Date.now();

  // caixa de ~25 km em volta da cidade
  const d = 0.25;
  const url =
    'https://nominatim.openstreetmap.org/search?' +
    new URLSearchParams({
      q,
      format: 'jsonv2',
      limit: '5',
      viewbox: `${lon - d},${lat + d},${lon + d},${lat - d}`,
      bounded: '1',
      'accept-language': 'pt-BR,pt',
    });
  const res = await net.fetch(url, {
    headers: { 'User-Agent': 'AtlasDeViagens/0.1 (aplicativo desktop pessoal)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const out = (Array.isArray(json) ? json : [])
    .map((r) => {
      const parts = String(r.display_name || '').split(',').map((x) => x.trim());
      return {
        label: r.name || parts[0] || q,
        detail: parts.slice(1, 3).join(', '),
        lat: Number(r.lat),
        lon: Number(r.lon),
      };
    })
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  poiCache.set(key, out);
  return out;
});

// ── Rotas do mapa do dia ──
// A pé: OSRM do OpenStreetMap (routing.openstreetmap.de, perfil "foot").
// Transporte público: Transitous (api.transitous.org), roteador aberto com horários de metrô/ônibus/trem.
const routeCache = new Map();
const isPt = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

/** decodifica polyline do Google/MOTIS com a precisão informada (5, 6 ou 7 casas) */
function decodePolyline(str, precision = 5) {
  const f = 10 ** precision;
  const out = [];
  let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && i < str.length);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d;
      else lon += d;
    }
    out.push([lat / f, lon / f]);
  }
  return out;
}

ipcMain.handle('route:walk', async (_e, a, b) => {
  if (!isPt(a) || !isPt(b)) throw new Error('pontos inválidos');
  const key = `walk|${a.lat.toFixed(5)},${a.lon.toFixed(5)}|${b.lat.toFixed(5)},${b.lon.toFixed(5)}`;
  if (routeCache.has(key)) return routeCache.get(key);
  const url =
    `https://routing.openstreetmap.de/routed-foot/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}` +
    '?overview=full&geometries=geojson';
  const res = await net.fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const r = json?.routes?.[0];
  if (json?.code !== 'Ok' || !r) return null;
  const out = {
    duration: r.duration,
    distance: r.distance,
    coords: (r.geometry?.coordinates ?? []).map(([lon, lat]) => [lat, lon]),
  };
  routeCache.set(key, out);
  return out;
});

const ymd = (d) => d.toISOString().slice(0, 10);
/**
 * Os horários do transporte só existem para as próximas semanas. Se o dia da viagem estiver longe,
 * usa o mesmo dia da semana mais próximo (o horário dos ônibus/metrôs costuma se repetir).
 */
function referenceDate(date) {
  const today = new Date(ymd(new Date()) + 'T00:00:00Z');
  const want = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : today;
  const days = (want - today) / 86400000;
  if (days >= 0 && days <= 21) return ymd(want);
  const d = new Date(today);
  d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() !== want.getUTCDay()) d.setUTCDate(d.getUTCDate() + 1);
  return ymd(d);
}

/** diferença (em minutos) entre o horário local de um fuso e o UTC, num instante */
function tzOffsetMin(tz, at) {
  try {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      }).formatToParts(at).map((x) => [x.type, x.value]),
    );
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(at.getTime() / 60000) * 60000) / 60000;
  } catch {
    return null;
  }
}
/** fuso já descoberto por região (~10 km) */
const tzByArea = new Map();
const areaKey = (p) => `${p.lat.toFixed(1)},${p.lon.toFixed(1)}`;

async function transitPlan(a, b, utc, arriveBy) {
  const url =
    'https://api.transitous.org/api/v1/plan?' +
    new URLSearchParams({
      fromPlace: `${a.lat},${a.lon}`,
      toPlace: `${b.lat},${b.lon}`,
      time: utc.toISOString(),
      arriveBy: String(arriveBy),
      numItineraries: '4',
    });
  const res = await net.fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const findTz = (json) => {
  for (const it of [...(json?.itineraries ?? []), ...(json?.direct ?? [])])
    for (const l of it.legs ?? []) if (l.from?.tz || l.to?.tz) return l.from?.tz || l.to?.tz;
  return null;
};

const legName = (l) => l.routeShortName || l.displayName || l.routeLongName || '';

ipcMain.handle('route:transit', async (_e, a, b, when) => {
  if (!isPt(a) || !isPt(b)) throw new Error('pontos inválidos');
  const time = /^\d{2}:\d{2}$/.test(when?.time) ? when.time : '10:00';
  const arriveBy = !!when?.arriveBy;
  const date = referenceDate(String(when?.date ?? ''));
  const key = `tr|${a.lat.toFixed(5)},${a.lon.toFixed(5)}|${b.lat.toFixed(5)},${b.lon.toFixed(5)}|${date}T${time}|${arriveBy}`;
  if (routeCache.has(key)) return routeCache.get(key);

  // horário local → UTC: usa o fuso já conhecido da região; senão estima pela longitude
  // e, se a resposta mostrar outro fuso, consulta de novo com o certo
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  const utcFor = (tz) => {
    const off = tz ? tzOffsetMin(tz, new Date(asUtc)) : null;
    return new Date(asUtc - (off ?? Math.round(b.lon / 15) * 60) * 60000);
  };
  const known = tzByArea.get(areaKey(b));
  let utc = utcFor(known);
  let json = await transitPlan(a, b, utc, arriveBy);
  const tz = findTz(json);
  if (tz) {
    tzByArea.set(areaKey(b), tz);
    if (tz !== known) {
      const fixed = utcFor(tz);
      if (fixed.getTime() !== utc.getTime()) json = await transitPlan(a, b, (utc = fixed), arriveBy);
    }
  }
  const its = Array.isArray(json?.itineraries) ? json.itineraries : [];
  const direct = Array.isArray(json?.direct) ? json.direct : [];
  // melhor opção: chega mais cedo (ou, chegando até o horário, sai mais tarde)
  const t = (s) => Date.parse(s) || 0;
  let best = its.slice().sort((x, y) => (arriveBy ? t(y.startTime) - t(x.startTime) : t(x.endTime) - t(y.endTime)))[0];
  // trecho curto: se ir a pé é tão rápido quanto, vai a pé
  const walk = direct.find((d) => d.legs?.every((l) => l.mode === 'WALK'));
  if (walk && (!best || walk.duration <= best.duration)) best = walk;
  if (!best) return null;

  const legs = (best.legs ?? []).map((l) => ({
    mode: String(l.mode || 'OTHER'),
    line: legName(l),
    headsign: l.headsign || '',
    color: /^[0-9a-f]{6}$/i.test(l.routeColor || '') ? '#' + l.routeColor : null,
    textColor: /^[0-9a-f]{6}$/i.test(l.routeTextColor || '') ? '#' + l.routeTextColor : null,
    from: l.from?.name === 'START' ? '' : l.from?.name || '',
    to: l.to?.name === 'END' ? '' : l.to?.name || '',
    start: l.startTime,
    end: l.endTime,
    tz: l.from?.tz || l.to?.tz || null,
    duration: l.duration ?? (t(l.endTime) - t(l.startTime)) / 1000,
    distance: l.distance ?? null,
    stops: Array.isArray(l.intermediateStops) ? l.intermediateStops.length + 1 : null,
    coords: l.legGeometry?.points ? decodePolyline(l.legGeometry.points, l.legGeometry.precision ?? 7) : [],
  }));
  const out = {
    duration: best.duration,
    start: best.startTime,
    end: best.endTime,
    transfers: best.transfers ?? 0,
    referenceDate: date,
    legs,
  };
  routeCache.set(key, out);
  return out;
});

// ── Atrações perto do trajeto (OpenStreetMap via Overpass) ──
// Servidores públicos do Overpass vivem lotados: tenta um de cada vez até algum responder.
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const nearCache = new Map();
const POI_MAIN = 'attraction|museum|viewpoint|gallery|zoo|aquarium|theme_park|monument|castle|ruins|archaeological_site|palace|fort|city_gate|tower';
const POI_WIKI = 'memorial|place_of_worship|park|garden|artwork|church|cathedral|fountain';
const KIND_KEYS = ['tourism', 'historic', 'amenity', 'leisure', 'building'];
const KIND_WEIGHT = {
  museum: 3, castle: 3, palace: 3, viewpoint: 3, zoo: 3, aquarium: 3, theme_park: 3, archaeological_site: 3, cathedral: 3,
  attraction: 2, gallery: 2, monument: 2, ruins: 2, fort: 2, city_gate: 2, tower: 2, park: 2, garden: 2, place_of_worship: 2, church: 2,
  memorial: 1, artwork: 1, fountain: 1,
};
const POI_FILTERS = [
  '[tourism~"^(attraction|museum|viewpoint|gallery|zoo|aquarium|theme_park)$"]',
  '[historic~"^(monument|castle|ruins|archaeological_site|palace|fort|city_gate|tower)$"]',
  '[wikidata][historic~"^(memorial|church|cathedral)$"]',
  '[wikidata][amenity~"^(place_of_worship|fountain)$"]',
  '[wikidata][leisure~"^(park|garden)$"]',
  '[wikidata][tourism=artwork]',
];

ipcMain.handle('poi:nearRoute', async (_e, lines, radius) => {
  if (!Array.isArray(lines)) return [];
  const r = Math.min(Math.max(Number(radius) || 150, 50), 400);
  const clean = lines
    .filter(Array.isArray)
    .map((l) => l.filter((p) => Array.isArray(p) && isPt({ lat: p[0], lon: p[1] })))
    .filter((l) => l.length >= 1)
    .slice(0, 40);
  if (!clean.length) return [];
  const around = clean.map((l) =>
    (l.length === 1 ? [l[0], l[0]] : l).map(([la, lo]) => `${la.toFixed(5)},${lo.toFixed(5)}`).join(','),
  );
  const key = `${r}|${around.join('/')}`;
  if (nearCache.has(key)) return nearCache.get(key);

  // um filtro por chave (usa o índice do Overpass; regex no nome da chave fica muito lento)
  const stmts = around.map((a) => POI_FILTERS.map((f) => `nwr(around:${r},${a})[name]${f};`).join('')).join('\n');
  const query = `[out:json][timeout:40];\n(\n${stmts}\n);\nout center tags 300;`;

  let json = null;
  let lastErr = null;
  for (const url of OVERPASS) {
    try {
      const res = await net.fetch(url, {
        method: 'POST',
        headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      json = JSON.parse(await res.text()); // página de erro em HTML → tenta o próximo
      if (!Array.isArray(json?.elements)) throw new Error('resposta inválida');
      break;
    } catch (err) {
      lastErr = lastErr ?? err;
      json = null;
    }
  }
  if (!json) throw lastErr ?? new Error('Overpass indisponível');

  const seen = new Set();
  const out = [];
  for (const el of json.elements) {
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const name = t['name:pt'] || t.name;
    const dedupe = name.toLowerCase();
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    let kind = '';
    for (const k of KIND_KEYS) {
      if (t[k] && t[k] !== 'yes' && (POI_MAIN + '|' + POI_WIKI).split('|').includes(t[k])) {
        kind = t[k];
        break;
      }
    }
    let wiki = null;
    const wp = t['wikipedia:pt'] ? `pt:${t['wikipedia:pt']}` : t.wikipedia;
    const m = /^([a-z-]{2,12}):(.+)$/.exec(wp || '');
    if (m) {
      const [title, anchor] = m[2].replace(/ /g, '_').split('#');
      wiki = `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(title)}` + (anchor ? `#${encodeURIComponent(anchor)}` : '');
    }
    else if (/^Q\d+$/.test(t.wikidata || '')) wiki = `https://www.wikidata.org/wiki/${t.wikidata}`;
    out.push({
      id: `${el.type}/${el.id}`,
      name,
      kind: kind || 'attraction',
      lat,
      lon,
      notable: !!(t.wikipedia || t['wikipedia:pt']),
      score: (t.wikipedia || t['wikipedia:pt'] ? 4 : t.wikidata ? 1 : 0) + (KIND_WEIGHT[kind] ?? 1),
      wiki,
      website: /^https?:\/\//.test(t.website || '') ? t.website : null,
    });
  }
  // os mais interessantes primeiro: com página na Wikipédia, e museus/castelos/mirantes antes de estátuas e placas
  out.sort((a, b) => b.score - a.score);
  const result = out.slice(0, 60).map(({ score, ...p }) => p);
  nearCache.set(key, result);
  return result;
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    backgroundColor: '#0a1020',
    title: 'Atlas de Viagens',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  // links externos abrem no navegador
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (ev, url) => {
    if (!(isDev && url.startsWith(DEV_URL))) ev.preventDefault();
  });

  if (isDev) {
    win.loadURL(DEV_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  protocol.handle('tiles', async (req) => {
    const m = /^tiles:\/\/osm\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.png$/.exec(req.url);
    if (!m) return new Response('', { status: 404 });
    const [z, x, y] = m.slice(1).map(Number);
    if (z > 19 || x >= 2 ** z || y >= 2 ** z) return new Response('', { status: 404 });
    const file = path.join(app.getPath('userData'), 'mapa-cache', String(z), String(x), `${y}.png`);
    const MAX_AGE = 30 * 24 * 3600 * 1000; // 30 dias
    try {
      if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < MAX_AGE) {
        return new Response(fs.readFileSync(file), { headers: { 'content-type': 'image/png' } });
      }
      const res = await net.fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
        headers: { 'User-Agent': 'AtlasDeViagens/0.1 (aplicativo desktop pessoal)' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buf);
      return new Response(buf, { headers: { 'content-type': 'image/png' } });
    } catch {
      // sem internet: usa o cache mesmo que antigo
      if (fs.existsSync(file)) return new Response(fs.readFileSync(file), { headers: { 'content-type': 'image/png' } });
      return new Response('', { status: 504 });
    }
  });
  protocol.handle('anexo', (req) => {
    const file = decodeURIComponent(new URL(req.url).hostname || new URL(req.url).pathname.replace(/^\/+/, ''));
    if (!SAFE_FILE.test(file) || file.endsWith('.pdf')) return new Response('', { status: 404 });
    const full = path.join(attachDir(), file);
    if (!fs.existsSync(full)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(full).toString());
  });
  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      cb({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: anexo: https://upload.wikimedia.org https://thumb.wikimedia.org tiles:; font-src 'self' data:",
          ],
        },
      });
    });
  }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
