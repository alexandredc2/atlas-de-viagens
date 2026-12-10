import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry, MultiLineString } from 'geojson';
import world110 from 'world-atlas/countries-110m.json';
import world50 from 'world-atlas/countries-50m.json';

type World = Topology<{ countries: GeometryCollection; land: GeometryCollection }>;

function build(topo: World) {
  return {
    land: feature(topo, topo.objects.land) as unknown as Feature,
    borders: mesh(topo, topo.objects.countries, (a, b) => a !== b) as MultiLineString,
    /** países separados, para desenhar só os que estão na vista */
    countries: (feature(topo, topo.objects.countries) as unknown as FeatureCollection).features
      .map((f) => f.geometry)
      .filter((g): g is Geometry => !!g),
  };
}

/** Resolução baixa: usada no globo, que redesenha a cada movimento */
export const world110m = build(world110 as unknown as World);
/** Resolução média: usada nos mapas de rota com zoom */
export const world50m = build(world50 as unknown as World);
