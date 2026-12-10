// Gera src/data/states.json (TopoJSON) a partir do Natural Earth
// "ne_10m_admin_1_states_provinces.geojson" (domínio público).
//
// Uso: node scripts/build-states.mjs <caminho-do-geojson>
//
// Cada unidade recebe: n = nome em português, c = país, i = código ISO do país, g = grupo.
// Em países onde o admin-1 é muito fino (ex.: 232 unidades no Reino Unido),
// as unidades são agrupadas por região; o app desenha só as linhas entre
// grupos diferentes do mesmo país.
import fs from 'node:fs';
import { topology } from 'topojson-server';
import { presimplify, quantile, simplify, filter, filterWeight } from 'topojson-simplify';
import { quantize } from 'topojson-client';

const [src] = process.argv.slice(2);
if (!src) {
  console.error('Uso: node scripts/build-states.mjs <ne_10m_admin_1_states_provinces.geojson>');
  process.exit(1);
}

const GROUP = {
  'United Kingdom': 'geonunit',
  Italy: 'region',
  France: 'region',
  Slovenia: 'region',
  Latvia: 'region',
  Malta: 'region',
  Philippines: 'region',
  Uganda: 'region',
};

const PT = {
  England: 'Inglaterra', Scotland: 'Escócia', Wales: 'País de Gales', 'Northern Ireland': 'Irlanda do Norte',
  Sicily: 'Sicília', Sicilia: 'Sicília', Sardegna: 'Sardenha', "Valle d'Aosta": 'Vale de Aosta', Apulia: 'Apúlia',
  Puglia: 'Apúlia', Calabria: 'Calábria', Campania: 'Campânia', 'Emilia-Romagna': 'Emília-Romanha',
  'Friuli-Venezia Giulia': 'Friul-Veneza Júlia', Liguria: 'Ligúria', Umbria: 'Úmbria', Marche: 'Marcas',
  Lazio: 'Lácio', Abruzzo: 'Abruzos', 'Trentino-Alto Adige': 'Trentino-Alto Ádige', Veneto: 'Vêneto',
  "Provence-Alpes-Côte-d'Azur": 'Provença-Alpes-Costa Azul', "Provence-Alpes-Côte d'Azur": 'Provença-Alpes-Costa Azul',
  'Auvergne-Rhône-Alpes': 'Auvérnia-Ródano-Alpes', 'Nouvelle-Aquitaine': 'Nova Aquitânia', Occitanie: 'Occitânia',
  'Hauts-de-France': 'Altos da França', 'Grand Est': 'Grande Leste', Bretagne: 'Bretanha', Normandie: 'Normandia',
  'Bourgogne-Franche-Comté': 'Borgonha-Franco-Condado', 'Centre-Val de Loire': 'Centro-Vale do Loire',
  'Pays de la Loire': 'Países do Loire', Corse: 'Córsega', Guadeloupe: 'Guadalupe', Martinique: 'Martinica',
  'Guyane française': 'Guiana Francesa', 'La Réunion': 'Reunião', Mayotte: 'Maiote',
};

const geo = JSON.parse(fs.readFileSync(src, 'utf-8'));
const features = geo.features
  .filter((f) => f.geometry)
  .map((f) => {
    const p = f.properties;
    const country = p.admin ?? '';
    const field = GROUP[country];
    let n;
    let g;
    if (field && p[field]) {
      n = PT[p[field]] ?? p[field];
      g = `${country}|${p[field]}`;
    } else {
      n = p.name_pt || p.name || '';
      // algumas traduções vêm cortadas (ex.: "Federal" para "Distrito Federal")
      if (p.name && p.name_pt && p.name !== p.name_pt && p.name.endsWith(' ' + p.name_pt)) n = p.name;
      g = `${country}|${p.adm1_code || n}`;
    }
    const iso = /^[A-Z]{2}$/.test(p.iso_a2 ?? '') ? p.iso_a2 : '';
    return { type: 'Feature', geometry: f.geometry, properties: { n, c: country, i: iso, g } };
  });

// sem quantizar aqui: o presimplify trabalha em coordenadas absolutas
let topo = topology({ states: { type: 'FeatureCollection', features } });
topo = presimplify(topo);
topo = simplify(topo, quantile(topo, 0.04)); // mantém ~4% dos pontos
topo = filter(topo, filterWeight(topo, quantile(topo, 0.04)));
// tira o peso (3ª coordenada) que o presimplify adiciona e recompacta
topo.arcs = topo.arcs.map((arc) => arc.map((p) => [p[0], p[1]]));
delete topo.transform;
topo = quantize(topo, 2e4);

const out = new URL('../src/data/states.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify(topo));
console.log(`${features.length} unidades → ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
