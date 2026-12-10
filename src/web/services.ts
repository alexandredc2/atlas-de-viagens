/*
 * Buscas e rotas feitas direto do navegador (versão de celular).
 * Mesma lógica do processo principal do Electron (electron/main.cjs), usando os mesmos serviços abertos,
 * que aceitam chamadas de páginas web (CORS).
 */
import type { LatLon, NearbyPoi, PoiResult, TransitRoute, WalkRoute } from '../api';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isPt = (p?: LatLon) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

// Nominatim: no máximo 1 requisição por segundo
let lastGeo = 0;
async function geoThrottle() {
  const wait = lastGeo + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastGeo = Date.now();
}

const poiCache = new Map<string, PoiResult[]>();
export async function searchPoi(query: string, lat: number, lon: number): Promise<PoiResult[]> {
  const q = query.trim().slice(0, 120);
  if (q.length < 2 || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  const key = `${q.toLowerCase()}|${lat.toFixed(2)}|${lon.toFixed(2)}`;
  const hit = poiCache.get(key);
  if (hit) return hit;
  await geoThrottle();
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
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { name?: string; display_name?: string; lat: string; lon: string }[];
  const out = (Array.isArray(json) ? json : [])
    .map((r) => {
      const parts = String(r.display_name || '').split(',').map((x) => x.trim());
      return { label: r.name || parts[0] || q, detail: parts.slice(1, 3).join(', '), lat: Number(r.lat), lon: Number(r.lon) };
    })
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  poiCache.set(key, out);
  return out;
}

const routeCache = new Map<string, unknown>();

function decodePolyline(str: string, precision = 5): [number, number][] {
  const f = 10 ** precision;
  const out: [number, number][] = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0;
      let result = 0;
      let b: number;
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

export async function routeWalk(a: LatLon, b: LatLon): Promise<WalkRoute | null> {
  if (!isPt(a) || !isPt(b)) throw new Error('pontos inválidos');
  const key = `walk|${a.lat.toFixed(5)},${a.lon.toFixed(5)}|${b.lat.toFixed(5)},${b.lon.toFixed(5)}`;
  if (routeCache.has(key)) return routeCache.get(key) as WalkRoute;
  const url = `https://routing.openstreetmap.de/routed-foot/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const r = json?.routes?.[0];
  if (json?.code !== 'Ok' || !r) return null;
  const out: WalkRoute = {
    duration: r.duration,
    distance: r.distance,
    coords: (r.geometry?.coordinates ?? []).map(([lon, lat]: [number, number]) => [lat, lon]),
  };
  routeCache.set(key, out);
  return out;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** horários só existem para as próximas semanas: usa o mesmo dia da semana mais próximo */
function referenceDate(date: string) {
  const today = new Date(ymd(new Date()) + 'T00:00:00Z');
  const want = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : today;
  const days = (want.getTime() - today.getTime()) / 86400000;
  if (days >= 0 && days <= 21) return ymd(want);
  const d = new Date(today);
  d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() !== want.getUTCDay()) d.setUTCDate(d.getUTCDate() + 1);
  return ymd(d);
}

function tzOffsetMin(tz: string, at: Date): number | null {
  try {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
        .formatToParts(at)
        .map((x) => [x.type, x.value]),
    );
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(at.getTime() / 60000) * 60000) / 60000;
  } catch {
    return null;
  }
}
const tzByArea = new Map<string, string>();
const areaKey = (p: LatLon) => `${p.lat.toFixed(1)},${p.lon.toFixed(1)}`;

/* eslint-disable @typescript-eslint/no-explicit-any */
async function transitPlan(a: LatLon, b: LatLon, utc: Date, arriveBy: boolean): Promise<any> {
  const url =
    'https://api.transitous.org/api/v1/plan?' +
    new URLSearchParams({
      fromPlace: `${a.lat},${a.lon}`,
      toPlace: `${b.lat},${b.lon}`,
      time: utc.toISOString(),
      arriveBy: String(arriveBy),
      numItineraries: '4',
    });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const findTz = (json: any): string | null => {
  for (const it of [...(json?.itineraries ?? []), ...(json?.direct ?? [])])
    for (const l of it.legs ?? []) if (l.from?.tz || l.to?.tz) return l.from?.tz || l.to?.tz;
  return null;
};
const legName = (l: any) => l.routeShortName || l.displayName || l.routeLongName || '';

export async function routeTransit(
  a: LatLon,
  b: LatLon,
  when: { date: string; time?: string; arriveBy?: boolean },
): Promise<TransitRoute | null> {
  if (!isPt(a) || !isPt(b)) throw new Error('pontos inválidos');
  const time = /^\d{2}:\d{2}$/.test(when?.time ?? '') ? when.time! : '10:00';
  const arriveBy = !!when?.arriveBy;
  const date = referenceDate(String(when?.date ?? ''));
  const key = `tr|${a.lat.toFixed(5)},${a.lon.toFixed(5)}|${b.lat.toFixed(5)},${b.lon.toFixed(5)}|${date}T${time}|${arriveBy}`;
  if (routeCache.has(key)) return routeCache.get(key) as TransitRoute | null;

  const asUtc = Date.parse(`${date}T${time}:00Z`);
  const utcFor = (tz?: string) => {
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
  const its: any[] = Array.isArray(json?.itineraries) ? json.itineraries : [];
  const direct: any[] = Array.isArray(json?.direct) ? json.direct : [];
  const t = (s: string) => Date.parse(s) || 0;
  let best = its.slice().sort((x, y) => (arriveBy ? t(y.startTime) - t(x.startTime) : t(x.endTime) - t(y.endTime)))[0];
  const walk = direct.find((d) => d.legs?.every((l: any) => l.mode === 'WALK'));
  if (walk && (!best || walk.duration <= best.duration)) best = walk;
  if (!best) return null;

  const out: TransitRoute = {
    duration: best.duration,
    start: best.startTime,
    end: best.endTime,
    transfers: best.transfers ?? 0,
    referenceDate: date,
    legs: (best.legs ?? []).map((l: any) => ({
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
    })),
  };
  routeCache.set(key, out);
  return out;
}

// ── Atrações perto do trajeto (Overpass) ──
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const POI_MAIN = 'attraction|museum|viewpoint|gallery|zoo|aquarium|theme_park|monument|castle|ruins|archaeological_site|palace|fort|city_gate|tower';
const POI_WIKI = 'memorial|place_of_worship|park|garden|artwork|church|cathedral|fountain';
const KIND_KEYS = ['tourism', 'historic', 'amenity', 'leisure', 'building'];
const KIND_WEIGHT: Record<string, number> = {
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
const nearCache = new Map<string, NearbyPoi[]>();

export async function poisNearRoute(lines: [number, number][][], radius: number): Promise<NearbyPoi[]> {
  if (!Array.isArray(lines)) return [];
  const r = Math.min(Math.max(Number(radius) || 150, 50), 400);
  const clean = lines
    .filter(Array.isArray)
    .map((l) => l.filter((p) => Array.isArray(p) && isPt({ lat: p[0], lon: p[1] })))
    .filter((l) => l.length >= 1)
    .slice(0, 40);
  if (!clean.length) return [];
  const around = clean.map((l) => (l.length === 1 ? [l[0], l[0]] : l).map(([la, lo]) => `${la.toFixed(5)},${lo.toFixed(5)}`).join(','));
  const key = `${r}|${around.join('/')}`;
  const hit = nearCache.get(key);
  if (hit) return hit;

  const stmts = around.map((a) => POI_FILTERS.map((f) => `nwr(around:${r},${a})[name]${f};`).join('')).join('\n');
  const query = `[out:json][timeout:40];\n(\n${stmts}\n);\nout center tags 300;`;
  let json: any = null;
  let lastErr: unknown = null;
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      json = JSON.parse(await res.text());
      if (!Array.isArray(json?.elements)) throw new Error('resposta inválida');
      break;
    } catch (err) {
      lastErr = lastErr ?? err;
      json = null;
    }
  }
  if (!json) throw lastErr ?? new Error('Overpass indisponível');

  const seen = new Set<string>();
  const out: (NearbyPoi & { score: number })[] = [];
  for (const el of json.elements) {
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const name: string = t['name:pt'] || t.name;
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
    let wiki: string | null = null;
    const wp = t['wikipedia:pt'] ? `pt:${t['wikipedia:pt']}` : t.wikipedia;
    const m = /^([a-z-]{2,12}):(.+)$/.exec(wp || '');
    if (m) {
      const [title, anchor] = m[2].replace(/ /g, '_').split('#');
      wiki = `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(title)}` + (anchor ? `#${encodeURIComponent(anchor)}` : '');
    } else if (/^Q\d+$/.test(t.wikidata || '')) wiki = `https://www.wikidata.org/wiki/${t.wikidata}`;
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
  out.sort((a, b) => b.score - a.score);
  const result = out.slice(0, 60).map(({ score: _s, ...p }) => p);
  nearCache.set(key, result);
  return result;
}
