import { geoCentroid, geoDistance } from 'd3-geo';
import type { Geometry, GeometryCollection, LineString, MultiLineString, Position } from 'geojson';

/** Geometria com um círculo envolvente (centro + raio em radianos) para descartar o que está fora da vista */
interface Cullable {
  geom: Geometry;
  c: [number, number];
  rad: number;
}

export interface CullSet {
  items: Cullable[];
}

function positions(g: Geometry): Position[] {
  switch (g.type) {
    case 'Point':
      return [g.coordinates];
    case 'MultiPoint':
    case 'LineString':
      return g.coordinates;
    case 'MultiLineString':
    case 'Polygon':
      return g.coordinates.flat();
    case 'MultiPolygon':
      return g.coordinates.flat(2);
    case 'GeometryCollection':
      return g.geometries.flatMap(positions);
  }
}

export function prepare(geoms: Geometry[]): CullSet {
  const items: Cullable[] = [];
  for (const geom of geoms) {
    const pts = positions(geom);
    if (!pts.length) continue;
    const c = geoCentroid(geom) as [number, number];
    let rad = 0;
    // amostra os pontos para o raio (suficiente com uma folga)
    const step = Math.max(1, Math.floor(pts.length / 400));
    for (let i = 0; i < pts.length; i += step) rad = Math.max(rad, geoDistance(c, pts[i] as [number, number]));
    items.push({ geom, c, rad: rad * 1.05 + 0.002 });
  }
  return { items };
}

/** Quebra um MultiLineString em linhas separadas, para poder descartar trechos */
export function splitLines(m: MultiLineString): LineString[] {
  return m.coordinates.map((coordinates) => ({ type: 'LineString', coordinates }));
}

/**
 * Raio angular visível: com zoom alto só uma calota pequena aparece na tela.
 * `halfDiag` = metade da diagonal da área de desenho, `r` = raio do globo em px.
 */
export function viewRadius(halfDiag: number, r: number): number {
  return halfDiag >= r ? Math.PI / 2 : Math.min(Math.PI / 2, Math.asin(halfDiag / r) + 0.05);
}

export function visible(set: CullSet, center: [number, number], viewRad: number): GeometryCollection {
  return {
    type: 'GeometryCollection',
    geometries: set.items.filter((it) => geoDistance(it.c, center) - it.rad < viewRad).map((it) => it.geom),
  };
}

/** Versão leve de linhas: mantém um a cada `k` pontos (e as pontas), para zoom baixo */
export function decimate(lines: LineString[], k: number): LineString[] {
  return lines.map((l) => {
    const c = l.coordinates;
    if (c.length <= 3) return l;
    const out = c.filter((_, i) => i % k === 0);
    if (out[out.length - 1] !== c[c.length - 1]) out.push(c[c.length - 1]);
    return { type: 'LineString', coordinates: out };
  });
}
