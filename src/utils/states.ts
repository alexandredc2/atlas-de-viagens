import { feature, merge, mesh } from 'topojson-client';
import { geoArea } from 'd3-geo';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Feature, MultiLineString, MultiPolygon, Polygon, Position } from 'geojson';
import statesTopo from '../data/states.json';

/** n = nome em português, c = país (inglês), i = ISO do país, g = grupo (identifica o estado) */
interface StateProps {
  n: string;
  c: string;
  i: string;
  g: string;
}

export interface StateInfo {
  /** identificador estável do estado (usado para marcar como visitado) */
  key: string;
  name: string;
  /** país em português */
  country: string;
  /** identificador do país (nome em inglês do Natural Earth) */
  countryKey: string;
  /** código ISO do país (2 letras), quando existe */
  iso: string;
}

type StatesTopology = Topology<{ states: GeometryCollection<StateProps> }>;
const topo = statesTopo as unknown as StatesTopology;
const geometries = topo.objects.states.geometries;
const propsOf = (g: (typeof geometries)[number]) => g.properties as StateProps;

/** Linhas entre estados/províncias do mesmo país (as fronteiras entre países vêm do mapa-múndi) */
export const stateLines = mesh(topo, topo.objects.states, (a, b) => {
  const pa = a.properties as StateProps;
  const pb = b.properties as StateProps;
  return a !== b && pa.c === pb.c && pa.g !== pb.g;
}) as MultiLineString;

/* ── Nome do país em português ── */

let regionNames: Intl.DisplayNames | null = null;
function countryPt(p: StateProps): string {
  if (!p.i) return p.c;
  try {
    regionNames ??= new Intl.DisplayNames(['pt-BR'], { type: 'region' });
    return regionNames.of(p.i) ?? p.c;
  } catch {
    return p.c;
  }
}

const info = (p: StateProps): StateInfo => ({ key: p.g, name: p.n, country: countryPt(p), countryKey: p.c, iso: p.i });

/* ── Busca de estado por coordenada ── */

interface Indexed {
  props: StateProps;
  polys: Position[][][];
  bbox: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
}

let index: Indexed[] | null = null;

function buildIndex(): Indexed[] {
  const fc = feature(topo, topo.objects.states);
  return fc.features
    .filter((f): f is Feature<Polygon | MultiPolygon, StateProps> => !!f.geometry)
    .map((f) => {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const poly of polys)
        for (const [x, y] of poly[0]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      return { props: f.properties, polys, bbox: [minX, minY, maxX, maxY] as Indexed['bbox'] };
    });
}

/** Ray casting no plano lon/lat (independe da orientação dos anéis) */
function inRing(x: number, y: number, ring: Position[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(x: number, y: number, poly: Position[][]) {
  if (!inRing(x, y, poly[0])) return false;
  for (let k = 1; k < poly.length; k++) if (inRing(x, y, poly[k])) return false; // buracos
  return true;
}

const atCache = new Map<string, StateInfo | null>();

/**
 * Estado/província de um ponto. Com `nearby`, cidades no litoral que caem um pouco
 * fora do contorno simplificado são atribuídas ao estado mais próximo (~35 km).
 */
export function stateAt(lon: number, lat: number, nearby = true): StateInfo | null {
  const ck = `${lon.toFixed(4)},${lat.toFixed(4)},${nearby}`;
  if (atCache.has(ck)) return atCache.get(ck)!;
  index ??= buildIndex();
  let found: StateInfo | null = null;
  for (const s of index) {
    const [a, b, c, d] = s.bbox;
    if (lon < a || lon > c || lat < b || lat > d) continue;
    if (s.polys.some((p) => inPolygon(lon, lat, p))) {
      found = info(s.props);
      break;
    }
  }
  if (!found && nearby) {
    const M = 0.35;
    let best: Indexed | null = null;
    let bestD = M * M;
    for (const s of index) {
      const [a, b, c, d] = s.bbox;
      if (lon < a - M || lon > c + M || lat < b - M || lat > d + M) continue;
      for (const poly of s.polys)
        for (const [x, y] of poly[0]) {
          const dd = (x - lon) ** 2 + (y - lat) ** 2;
          if (dd < bestD) {
            bestD = dd;
            best = s;
          }
        }
    }
    if (best) found = info(best.props);
  }
  atCache.set(ck, found);
  return found;
}

/** Lista de estados/regiões de um país (um item por grupo) */
const statesByCountry = new Map<string, { key: string; name: string }[]>();
export function statesOf(countryKey: string): { key: string; name: string }[] {
  let list = statesByCountry.get(countryKey);
  if (!list) {
    const seen = new Map<string, string>();
    for (const g of geometries) {
      const p = propsOf(g);
      if (p.c === countryKey && !seen.has(p.g)) seen.set(p.g, p.n);
    }
    list = [...seen].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    statesByCountry.set(countryKey, list);
  }
  return list;
}

let countryList: { key: string; name: string }[] | null = null;
/** Todos os países dos dados, com nome em português */
export function allCountries(): { key: string; name: string }[] {
  if (!countryList) {
    const seen = new Map<string, StateProps>();
    for (const g of geometries) {
      const p = propsOf(g);
      if (!seen.has(p.c)) seen.set(p.c, p);
    }
    countryList = [...seen.values()]
      .map((p) => ({ key: p.c, name: countryPt(p) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  return countryList;
}

export function countryName(countryKey: string): string {
  const g = geometries.find((x) => propsOf(x).c === countryKey);
  return g ? countryPt(propsOf(g)) : countryKey;
}

/** Compatibilidade: só nome do estado e país */
export function regionAt(lon: number, lat: number): { name: string; country: string } | null {
  const s = stateAt(lon, lat);
  return s ? { name: s.name, country: s.country } : null;
}

export function stateInfo(key: string): StateInfo | null {
  const g = geometries.find((x) => propsOf(x).g === key);
  return g ? info(propsOf(g)) : null;
}

/* ── Contorno do estado para pintar no globo ── */

const shapeCache = new Map<string, Feature<MultiPolygon> | null>();

/**
 * Área do estado (unindo as unidades do grupo). O d3 desenha esferas com a regra
 * "horário = dentro"; polígonos na orientação oposta pintariam o resto do planeta,
 * então cada polígono com área > meia esfera é invertido.
 */
export function stateShape(key: string): Feature<MultiPolygon> | null {
  return shapeOf('s:' + key, (p) => p.g === key);
}

/** Área do país inteiro (união de todos os seus estados) */
export function countryShape(countryKey: string): Feature<MultiPolygon> | null {
  return shapeOf('c:' + countryKey, (p) => p.c === countryKey);
}

function shapeOf(cacheKey: string, match: (p: StateProps) => boolean): Feature<MultiPolygon> | null {
  if (shapeCache.has(cacheKey)) return shapeCache.get(cacheKey)!;
  const parts = geometries.filter((x) => match(propsOf(x)));
  let shape: Feature<MultiPolygon> | null = null;
  if (parts.length) {
    const mp = merge(topo, parts as Parameters<typeof merge>[1]);
    mp.coordinates = mp.coordinates.map((poly) =>
      geoArea({ type: 'Polygon', coordinates: poly }) > 2 * Math.PI ? poly.map((ring) => [...ring].reverse()) : poly,
    );
    shape = { type: 'Feature', properties: {}, geometry: mp };
  }
  shapeCache.set(cacheKey, shape);
  return shape;
}
