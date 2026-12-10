import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { BedDouble, ExternalLink, Footprints, Loader2, MapPin, Ruler, Search, Sparkles, TrainFront } from 'lucide-react';
import { useStore } from '../store';
import { isDesktop, storage, type NearbyPoi, type PoiResult, type TransitLeg, type TransitRoute, type WalkRoute } from '../api';
import type { Activity, GeoPoint, Place, Transport, TransportMode, Trip } from '../types';
import { TRANSPORT_LABEL } from '../model';
import { dayMonth, weekday } from '../utils/dates';
import { Modal } from './ui';
import { LOCAL_MODE_LABEL } from './forms';

/* Mapa do dia: lugares das atividades em ordem de horário, com o hotel no começo e no fim. */

interface Entry {
  key: string;
  stopIdx: number;
  kind: 'hotel' | 'act' | 'move' | 'transit';
  title: string;
  time?: string;
  /** fim da atividade (para saber a hora de sair dela) */
  endTime?: string;
  place: GeoPoint | null | undefined;
  /** texto usado para procurar o lugar */
  query: string;
  activityId?: string;
  /** saída/chegada de um transporte entre cidades (número = transportToNext daquela parada) */
  transit?: { ref: 'outbound' | 'inbound' | number; end: 'from' | 'to' };
  /** chave de ordenação dentro da cidade */
  sort?: string;
}

type TransitRef = NonNullable<Entry['transit']>['ref'];
const transportOf = (t: Trip, r: TransitRef): Transport | undefined =>
  r === 'outbound' ? t.outbound : r === 'inbound' ? t.inbound : t.stops[r]?.transportToNext;

/** o que procurar no mapa para a estação de cada meio de transporte (vazio = marcar à mão) */
const TRANSIT_QUERY: Partial<Record<TransportMode, string>> = {
  trem: 'railway station',
  aviao: 'airport',
  onibus: 'bus station',
  barco: 'ferry terminal',
};
const cls = (k: Entry['kind']) => (k === 'transit' ? 'move' : k);

const KM = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

/* ── modo do trajeto ── */
type RouteMode = 'reta' | 'pe' | 'transporte';
const MODE_KEY = 'daymap-modo';
const loadMode = (): RouteMode => {
  const m = localStorage.getItem(MODE_KEY);
  return m === 'pe' || m === 'transporte' ? m : 'reta';
};
type LegRoute = { kind: 'pe'; r: WalkRoute } | { kind: 'transporte'; r: TransitRoute } | { kind: 'erro' } | { kind: 'curto' };

const MIN = (s: number) => {
  const m = Math.max(1, Math.round(s / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`;
};
const TRANSIT_MODE_LABEL: Record<string, string> = {
  WALK: 'A pé',
  BUS: 'Ônibus',
  COACH: 'Ônibus',
  TRAM: 'Bonde',
  SUBWAY: 'Metrô',
  METRO: 'Metrô',
  RAIL: 'Trem',
  REGIONAL_RAIL: 'Trem',
  REGIONAL_FAST_RAIL: 'Trem',
  SUBURBAN: 'Trem',
  HIGHSPEED_RAIL: 'Trem',
  LONG_DISTANCE: 'Trem',
  NIGHT_RAIL: 'Trem',
  FERRY: 'Barco',
  CABLE_CAR: 'Teleférico',
  AERIAL_LIFT: 'Teleférico',
  FUNICULAR: 'Funicular',
};
const DEFAULT_LINE_COLOR = '#f59e0b';
/** hora local (HH:MM) de um horário ISO, no fuso da parada */
const clock = (iso: string, tz: string | null) => {
  try {
    return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: tz ?? undefined }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
};
const legTz = (r: TransitRoute) => r.legs.find((l) => l.tz)?.tz ?? null;

/* ── atrações perto do trajeto ── */
const POI_KEY = 'daymap-atracoes';
const POI_RADIUS = 150;
const POI_KIND_LABEL: Record<string, string> = {
  attraction: 'Atração',
  museum: 'Museu',
  gallery: 'Galeria',
  viewpoint: 'Mirante',
  zoo: 'Zoológico',
  aquarium: 'Aquário',
  theme_park: 'Parque temático',
  monument: 'Monumento',
  memorial: 'Memorial',
  castle: 'Castelo',
  ruins: 'Ruínas',
  archaeological_site: 'Sítio arqueológico',
  palace: 'Palácio',
  fort: 'Forte',
  city_gate: 'Portão histórico',
  tower: 'Torre',
  place_of_worship: 'Igreja / templo',
  church: 'Igreja',
  cathedral: 'Catedral',
  park: 'Parque',
  garden: 'Jardim',
  artwork: 'Obra de arte',
  fountain: 'Fonte',
};
/** afina a linha: um ponto a cada ~60 m basta para buscar ao redor */
const thin = (pts: [number, number][]) => {
  const out: [number, number][] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || L.latLng(last).distanceTo(L.latLng(p)) >= 60) out.push(p);
  }
  const end = pts[pts.length - 1];
  if (end && out[out.length - 1] !== end) out.push(end);
  // no máximo ~150 pontos por linha
  const step = Math.ceil(out.length / 150);
  return step > 1 ? out.filter((_, i) => i % step === 0 || i === out.length - 1) : out;
};

/** "Tube → Tower Hill" procura "Tower Hill": o destino é o lugar */
const placeQuery = (title: string) => {
  const parts = title.split(/→|->/);
  return parts[parts.length - 1].trim();
};

export function DayMap({
  trip,
  date,
  stopIdxs,
  places,
  onClose,
}: {
  trip: Trip;
  date: string;
  stopIdxs: number[];
  places: Map<string, Place>;
  onClose(): void;
}) {
  const update = useStore((s) => s.update);
  const cityOf = (i: number) => places.get(trip.stops[i].placeId);
  const cities = stopIdxs.map(cityOf).filter((p): p is Place => !!p);

  // ── monta a lista do dia
  const entries = useMemo(() => {
    const out: Entry[] = [];
    const hotel = (i: number, pos: 'start' | 'end') => {
      const l = trip.stops[i].lodging;
      if (!l?.name) return;
      out.push({
        key: `hotel-${pos}-${i}`,
        stopIdx: i,
        kind: 'hotel',
        title: l.name,
        place: l.place,
        query: l.address?.trim() || l.name,
      });
    };
    const first = stopIdxs[0];
    const last = stopIdxs[stopIdxs.length - 1];
    // começa no hotel só se dormiu lá na noite anterior (não no dia em que chega na cidade)
    if (first !== undefined && date > trip.stops[first].startDate) hotel(first, 'start');
    for (const i of stopIdxs) {
      const stop = trip.stops[i];
      const city = places.get(stop.placeId)?.name ?? '';
      const inStop = (d?: string): d is string => !!d && d >= stop.startDate && d <= stop.endDate;
      const day: Entry[] = [];
      // chegada na cidade (estação/aeroporto)
      const arrRef: TransitRef = i === 0 ? 'outbound' : i - 1;
      const arrT = transportOf(trip, arrRef);
      if (arrT && date === (inStop(arrT.arrivalDate) ? arrT.arrivalDate : stop.startDate))
        day.push({
          key: `arr-${i}`,
          stopIdx: i,
          kind: 'transit',
          title: `Chegada a ${city}` + (arrT.mode ? ` · ${TRANSPORT_LABEL[arrT.mode]}` : ''),
          time: arrT.arrivalTime,
          place: arrT.toPlace,
          query: (arrT.mode && TRANSIT_QUERY[arrT.mode]) || '',
          transit: { ref: arrRef, end: 'to' },
          sort: arrT.arrivalTime ?? '00:00',
        });
      for (const a of stop.activities.filter((a) => a.date === date))
        day.push({
          key: a.id,
          stopIdx: i,
          kind: a.kind === 'deslocamento' ? 'move' : 'act',
          title: a.title,
          time: a.time,
          endTime: a.endTime,
          place: a.place,
          query: placeQuery(a.title),
          activityId: a.id,
          sort: a.time ?? '99',
        });
      // saída da cidade (estação/aeroporto)
      const depRef: TransitRef = i === trip.stops.length - 1 ? 'inbound' : i;
      const depT = transportOf(trip, depRef);
      if (depT && date === (inStop(depT.date) ? depT.date : stop.endDate))
        day.push({
          key: `dep-${i}`,
          stopIdx: i,
          kind: 'transit',
          title: `Saída de ${city}` + (depT.mode ? ` · ${TRANSPORT_LABEL[depT.mode]}` : ''),
          time: depT.time,
          place: depT.fromPlace,
          query: (depT.mode && TRANSIT_QUERY[depT.mode]) || '',
          transit: { ref: depRef, end: 'from' },
          sort: depT.time ?? '~',
        });
      out.push(...day.sort((a, b) => a.sort!.localeCompare(b.sort!)));
    }
    // termina no hotel só se vai dormir lá (não no dia em que vai embora da cidade)
    if (last !== undefined && date < trip.stops[last].endDate) hotel(last, 'end');
    return out;
  }, [trip, date, stopIdxs]);

  // ── grava o local encontrado (ou null = sem local)
  const savePlace = (e: Entry, place: GeoPoint | null | undefined) =>
    update((d) => {
      const t = d.trips.find((x) => x.id === trip.id)!;
      const st = t.stops[e.stopIdx];
      if (e.kind === 'hotel') {
        if (st.lodging) st.lodging.place = place;
      } else if (e.transit) {
        const tr = transportOf(t, e.transit.ref);
        if (tr) tr[e.transit.end === 'from' ? 'fromPlace' : 'toPlace'] = place;
      } else {
        const a = st.activities.find((x) => x.id === e.activityId) as Activity | undefined;
        if (a) a.place = place;
      }
    });

  // ── localiza sozinho o que ainda não foi procurado (um por vez, por causa do limite do serviço)
  const [locating, setLocating] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const pending = entries.filter((e) => e.place === undefined && e.query.length >= 2);
  const pendingKey = pending.map((e) => e.key).join('|');
  useEffect(() => {
    if (!storage.searchPoi || !pending.length) return;
    let alive = true;
    (async () => {
      const done = new Set<string>();
      for (const e of pending) {
        if (!alive) return;
        // o hotel aparece duas vezes (início e fim): procura uma vez só
        const dedupe = e.kind === 'hotel' ? `h${e.stopIdx}` : e.key;
        if (done.has(dedupe)) continue;
        done.add(dedupe);
        const city = cityOf(e.stopIdx);
        if (!city) continue;
        setLocating(e.key);
        try {
          const [hit] = await storage.searchPoi!(e.query, city.lat, city.lon);
          if (!alive) return;
          savePlace(e, hit ? { lat: hit.lat, lon: hit.lon, label: [hit.label, hit.detail].filter(Boolean).join(', ') } : null);
        } catch {
          if (alive) setOffline(true);
          break;
        }
      }
      if (alive) setLocating(null);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  // ── trajeto: pontos localizados na ordem
  const route = entries.filter((e): e is Entry & { place: GeoPoint } => !!e.place);
  const legs = route.slice(1).map((e, i) => L.latLng(route[i].place.lat, route[i].place.lon).distanceTo(L.latLng(e.place.lat, e.place.lon)));
  const total = legs.reduce((a, b) => a + b, 0);
  // ── trajeto pelas ruas (a pé / transporte público), um trecho por vez
  const canRoute = !!storage.routeWalk && !!storage.routeTransit;
  const [mode, setModeState] = useState<RouteMode>(() => (canRoute ? loadMode() : 'reta'));
  const setMode = (m: RouteMode) => {
    setModeState(m);
    localStorage.setItem(MODE_KEY, m);
  };
  const [legRoutes, setLegRoutes] = useState<Record<string, LegRoute>>({});
  const legKey = (i: number) => {
    const a = route[i];
    const b = route[i + 1];
    return `${mode}|${a.place.lat},${a.place.lon}|${b.place.lat},${b.place.lon}|${a.endTime ?? a.time ?? ''}|${b.time ?? ''}`;
  };
  const legKeys = mode === 'reta' ? [] : route.slice(1).map((_, i) => legKey(i));
  const legKeysJoined = legKeys.join('#');
  useEffect(() => {
    if (mode === 'reta') return;
    let alive = true;
    (async () => {
      for (let i = 0; i < route.length - 1; i++) {
        const k = legKey(i);
        if (!alive) return;
        if (legRoutes[k]) continue;
        const a = route[i];
        const b = route[i + 1];
        let res: LegRoute;
        if (legs[i] < 40) res = { kind: 'curto' };
        else
          try {
            if (mode === 'pe') {
              const r = await storage.routeWalk!(a.place, b.place);
              res = r ? { kind: 'pe', r } : { kind: 'erro' };
            } else {
              // chegar no horário do próximo ponto; se ele não tem horário, sair na hora do ponto atual
              const when = b.time
                ? { date, time: b.time, arriveBy: true }
                : { date, time: a.endTime ?? a.time ?? '10:00', arriveBy: false };
              const r = await storage.routeTransit!(a.place, b.place, when);
              res = r ? { kind: 'transporte', r } : { kind: 'erro' };
            }
          } catch {
            res = { kind: 'erro' };
          }
        if (!alive) return;
        setLegRoutes((m) => ({ ...m, [k]: res }));
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legKeysJoined, mode]);
  const legRoute = (i: number): LegRoute | undefined => (mode === 'reta' ? undefined : legRoutes[legKeys[i]]);
  const routingBusy = mode !== 'reta' && legKeys.some((k) => !legRoutes[k]);
  const routed = legKeys.map((k) => legRoutes[k]);
  const totalTime = routed.reduce((s, r) => s + (r?.kind === 'pe' || r?.kind === 'transporte' ? r.r.duration : 0), 0);
  const totalWalk = routed.reduce((s, r, i) => s + (r?.kind === 'pe' ? r.r.distance : r?.kind === 'erro' ? 0 : r?.kind === 'curto' ? legs[i] : 0), 0);
  const refDates = [...new Set(routed.flatMap((r) => (r?.kind === 'transporte' && r.r.referenceDate !== date ? [r.r.referenceDate] : [])))];

  // ── atrações perto do trajeto (só por curiosidade)
  const canPois = !!storage.poisNearRoute;
  const [showPois, setShowPoisState] = useState(() => localStorage.getItem(POI_KEY) !== '0');
  const setShowPois = (v: boolean) => {
    setShowPoisState(v);
    localStorage.setItem(POI_KEY, v ? '1' : '0');
  };
  const [pois, setPois] = useState<NearbyPoi[] | null>(null);
  const [poisState, setPoisState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [allPois, setAllPois] = useState(false);
  // as linhas por onde se anda (no transporte, só os trechos a pé: do metrô não dá pra ver nada)
  const walkLines: [number, number][][] = [];
  if (route.length > 1 && !routingBusy) {
    if (mode === 'reta') walkLines.push(route.map((e) => [e.place.lat, e.place.lon]));
    else
      route.slice(1).forEach((b, i) => {
        const a = route[i];
        const r = legRoute(i);
        if (r?.kind === 'pe') walkLines.push(r.r.coords);
        else if (r?.kind === 'transporte') r.r.legs.forEach((l) => l.mode === 'WALK' && l.coords.length > 1 && walkLines.push(l.coords));
        else if (r?.kind === 'erro')
          walkLines.push([
            [a.place.lat, a.place.lon],
            [b.place.lat, b.place.lon],
          ]);
      });
  } else if (route.length === 1) walkLines.push([[route[0].place.lat, route[0].place.lon]]);
  const poiLines = walkLines.map(thin).filter((l) => l.length);
  const poiLinesKey = JSON.stringify(poiLines);
  useEffect(() => {
    if (!canPois || !showPois || !poiLines.length) {
      setPois(null);
      setPoisState('idle');
      return;
    }
    let alive = true;
    setPoisState('loading');
    const t = setTimeout(async () => {
      try {
        const found = await storage.poisNearRoute!(poiLines, POI_RADIUS);
        if (!alive) return;
        // tira o que já está no roteiro do dia
        const planned = route.map((e) => L.latLng(e.place.lat, e.place.lon));
        const titles = entries.map((e) => e.title.toLowerCase());
        setPois(
          found.filter(
            (p) =>
              !planned.some((q) => q.distanceTo(L.latLng(p.lat, p.lon)) < 70) &&
              !titles.some((t) => t.includes(p.name.toLowerCase())),
          ),
        );
        setPoisState('idle');
      } catch {
        if (alive) setPoisState('error');
      }
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poiLinesKey, showPois]);

  const numberOf = new Map<string, number>();
  let n = 0;
  for (const e of entries) if (e.kind !== 'hotel' && e.place) numberOf.set(e.key, ++n);

  // ── correção manual (pela busca ou clicando no mapa)
  const [editing, setEditing] = useState<string | null>(null);
  const pickOnMap = useRef<(lat: number, lon: number) => void>(() => {});
  pickOnMap.current = (lat, lon) => {
    const e = entries.find((x) => x.key === editing);
    if (!e) return;
    savePlace(e, { lat, lon, label: `Ponto marcado no mapa (${lat.toFixed(5)}, ${lon.toFixed(5)})`, manual: true });
    setEditing(null);
  };

  // ── mapa
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const poiLayer = useRef<L.LayerGroup | null>(null);
  const poiMarkers = useRef(new Map<string, L.Marker>());
  /** só enquadra o mapa quando os pontos mudam (não a cada rota que chega) */
  const fitted = useRef(new Set<string>());

  useEffect(() => {
    if (!mapEl.current) return;
    const m = L.map(mapEl.current, { zoomControl: true });
    // blocos do OpenStreetMap servidos pelo app (tiles://), escurecidos por CSS para combinar com o tema
    // no celular os blocos vêm direto do OpenStreetMap (o service worker guarda os já vistos)
    L.tileLayer(isDesktop ? 'tiles://osm/{z}/{x}/{y}.png' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'dark-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    poiLayer.current = L.layerGroup().addTo(m);
    m.on('click', (ev: L.LeafletMouseEvent) => {
      setSelLeg(null);
      pickOnMap.current(ev.latlng.lat, ev.latlng.lng);
    });
    map.current = m;
    const c = cities[0];
    m.setView(c ? [c.lat, c.lon] : [0, 0], c ? 13 : 2);
    setTimeout(() => m.invalidateSize(), 60);
    return () => {
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const routeKey = route.map((e) => `${e.key}:${e.place.lat},${e.place.lon}`).join('|');
  // trecho destacado (clique numa rota do mapa ou no trecho da lista); clique fora limpa
  const [selLeg, setSelLeg] = useState<number | null>(null);
  const legLayers = useRef(new Map<number, { line: L.Polyline; base: L.PathOptions }[]>());
  const legPoints = useRef(new Map<number, L.LatLngExpression[][]>());
  useEffect(() => setSelLeg(null), [routeKey, mode]);
  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    markers.current.clear();
    legLayers.current.clear();
    legPoints.current.clear();
    const selectFromMap = (ev: L.LeafletMouseEvent, i: number) => {
      L.DomEvent.stopPropagation(ev);
      setSelLeg((cur) => (cur === i ? null : i));
    };
    const draw = (i: number, pts: L.LatLngExpression[], opts: L.PathOptions, tooltip?: string) => {
      const line = L.polyline(pts, { ...opts, className: 'route-hit' }).on('click', (ev) => selectFromMap(ev, i)).addTo(g);
      if (tooltip) line.bindTooltip(tooltip, { sticky: true });
      const list = legLayers.current.get(i) ?? [];
      list.push({ line, base: opts });
      legLayers.current.set(i, list);
      legPoints.current.set(i, [...(legPoints.current.get(i) ?? []), pts]);
    };
    for (let i = 0; i < route.length - 1; i++) {
      const a: [number, number] = [route[i].place.lat, route[i].place.lon];
      const b: [number, number] = [route[i + 1].place.lat, route[i + 1].place.lon];
      const r = mode === 'reta' ? undefined : legRoute(i);
      if (mode === 'reta') draw(i, [a, b], { color: '#5aa9ff', weight: 3, opacity: 0.85, dashArray: '6 8' });
      else if (r?.kind === 'pe') {
        draw(i, r.r.coords, { color: '#5aa9ff', weight: 4, opacity: 0.9 });
      } else if (r?.kind === 'transporte') {
        for (const l of r.r.legs) {
          if (l.coords.length < 2) continue;
          if (l.mode === 'WALK') draw(i, l.coords, { color: '#9fb4d6', weight: 3, opacity: 0.9, dashArray: '2 6' });
          else {
            draw(i, l.coords, { color: '#0a1020', weight: 8, opacity: 0.6 });
            draw(i, l.coords, { color: l.color ?? DEFAULT_LINE_COLOR, weight: 5, opacity: 0.95 }, `${TRANSIT_MODE_LABEL[l.mode] ?? 'Transporte'} ${l.line}`.trim());
          }
        }
      } else if (r?.kind !== 'curto') {
        // calculando ou sem rota: linha reta clarinha
        draw(i, [a, b], { color: '#5aa9ff', weight: 2, opacity: 0.45, dashArray: '4 8' });
      }
      // faixa invisível e larga por baixo do trecho, para o clique (e o dedo) acertar fácil
      const pts = legPoints.current.get(i);
      if (pts)
        L.polyline(pts, { color: '#000', weight: 18, opacity: 0, className: 'route-hit' })
          .on('click', (ev) => selectFromMap(ev, i))
          .addTo(g)
          .bringToBack();
    }
    const fit = !fitted.current.has(routeKey);
    fitted.current.add(routeKey);
    for (const e of route) {
      if (markers.current.has(e.kind === 'hotel' ? `hotel${e.stopIdx}` : e.key) && e.kind === 'hotel') continue;
      const label = e.kind === 'hotel' ? 'H' : String(numberOf.get(e.key) ?? '');
      const mk = L.marker([e.place.lat, e.place.lon], {
        icon: L.divIcon({
          className: 'map-pin' + (e.kind === 'hotel' ? ' hotel' : cls(e.kind) === 'move' ? ' move' : ''),
          html: `<span>${label}</span>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
        title: e.title,
      })
        .bindPopup(`<strong>${escapeHtml(e.title)}</strong>${e.time ? `<br>${e.time}` : ''}<br><small>${escapeHtml(e.place.label)}</small>`)
        .addTo(g);
      markers.current.set(e.kind === 'hotel' ? `hotel${e.stopIdx}` : e.key, mk);
    }
    if (!fit) return;
    if (route.length === 1) m.setView([route[0].place.lat, route[0].place.lon], 15);
    else if (route.length > 1)
      m.fitBounds(L.latLngBounds(route.map((e) => [e.place.lat, e.place.lon] as [number, number])), { padding: [40, 40], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, mode, legKeys.map((k) => (legRoutes[k] ? '1' : '0')).join('')]);

  // aplica o destaque: trecho escolhido mais grosso e na frente, os outros apagados
  useEffect(() => {
    for (const [i, list] of legLayers.current) {
      for (const { line, base } of list) {
        const on = selLeg === i;
        line.setStyle(
          selLeg === null
            ? base
            : on
              ? { ...base, weight: (base.weight ?? 3) + 3, opacity: Math.max(base.opacity ?? 1, 0.95) }
              : { ...base, opacity: (base.opacity ?? 1) * 0.25 },
        );
      }
    }
    if (selLeg !== null) for (const { line } of legLayers.current.get(selLeg) ?? []) line.bringToFront();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selLeg, routeKey, mode, legKeys.map((k) => (legRoutes[k] ? '1' : '0')).join('')]);
  const pickLeg = (i: number) => {
    const next = selLeg === i ? null : i;
    setSelLeg(next);
    const pts = next === null ? undefined : legPoints.current.get(next);
    if (pts && map.current) map.current.flyToBounds(L.latLngBounds(pts.flat() as L.LatLngExpression[]), { padding: [50, 50], maxZoom: 16, duration: 0.6 });
  };

  // marcadores das atrações (estrelinhas)
  useEffect(() => {
    const g = poiLayer.current;
    if (!g) return;
    g.clearLayers();
    poiMarkers.current.clear();
    for (const p of pois ?? []) {
      const kind = POI_KIND_LABEL[p.kind] ?? 'Atração';
      const links = [
        p.wiki && `<a href="${escapeHtml(p.wiki)}" target="_blank" rel="noreferrer">Wikipédia ↗</a>`,
        p.website && `<a href="${escapeHtml(p.website)}" target="_blank" rel="noreferrer">Site ↗</a>`,
      ].filter(Boolean);
      const mk = L.marker([p.lat, p.lon], {
        icon: L.divIcon({
          className: 'map-poi' + (p.notable ? ' notable' : ''),
          html: '<span>★</span>',
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
        title: `${p.name} · ${kind}`,
        zIndexOffset: -100,
      })
        .bindPopup(
          `<strong>${escapeHtml(p.name)}</strong><br><small>${kind} · perto do trajeto</small>` +
            (links.length ? `<br>${links.join(' · ')}` : ''),
        )
        .addTo(g);
      poiMarkers.current.set(p.id, mk);
    }
  }, [pois]);
  const focusPoi = (p: NearbyPoi) => {
    map.current?.flyTo([p.lat, p.lon], Math.max(map.current.getZoom(), 16), { duration: 0.6 });
    poiMarkers.current.get(p.id)?.openPopup();
  };

  const focus = (e: Entry) => {
    if (!e.place || !map.current) return;
    map.current.flyTo([e.place.lat, e.place.lon], Math.max(map.current.getZoom(), 15), { duration: 0.6 });
    markers.current.get(e.kind === 'hotel' ? `hotel${e.stopIdx}` : e.key)?.openPopup();
  };

  const moveLabel = (e: Entry) => {
    const a = trip.stops[e.stopIdx].activities.find((x) => x.id === e.activityId);
    return 'Deslocamento' + (a?.localMode ? ` · ${LOCAL_MODE_LABEL[a.localMode]}` : '');
  };


  const cityNames = [...new Set(cities.map((c) => c.name))].join(' → ');
  return (
    <Modal title={`Mapa do dia · ${dayMonth(date)} (${weekday(date)}) · ${cityNames}`} onClose={onClose} width={1120}>
      <div className="daymap">
        <div className="daymap-list">
          {canRoute && (
            <div className="segmented daymap-modes">
              <button className={mode === 'reta' ? 'on' : ''} onClick={() => setMode('reta')} title="Linha reta entre os pontos">
                <Ruler size={14} /> Linha reta
              </button>
              <button className={mode === 'pe' ? 'on' : ''} onClick={() => setMode('pe')} title="Caminho a pé pelas ruas">
                <Footprints size={14} /> A pé
              </button>
              <button className={mode === 'transporte' ? 'on' : ''} onClick={() => setMode('transporte')} title="Metrô, ônibus, trem e bonde">
                <TrainFront size={14} /> Transporte
              </button>
            </div>
          )}
          {entries.length === 0 && <p className="muted small">Nenhuma atividade neste dia ainda.</p>}
          {entries.map((e, i) => {
            const prevRoute = route.findIndex((r) => r.key === e.key);
            const leg = prevRoute > 0 ? legs[prevRoute - 1] : undefined;
            return (
              <div key={e.key}>
                {leg !== undefined && (
                  <div
                    className={'daymap-leg-wrap' + (selLeg === prevRoute - 1 ? ' sel' : selLeg !== null ? ' dim' : '')}
                    onClick={() => pickLeg(prevRoute - 1)}
                    title="Destacar este trecho no mapa"
                  >
                    <LegInfo straight={leg} mode={mode} r={legRoute(prevRoute - 1)} />
                  </div>
                )}
                <div className={'daymap-item ' + cls(e.kind) + (e.place ? ' located' : '')} onClick={() => focus(e)}>
                  <span className={'daymap-num ' + cls(e.kind)}>
                    {e.kind === 'hotel' ? <BedDouble size={14} /> : e.place ? numberOf.get(e.key) : cls(e.kind) === 'move' ? '↝' : '–'}
                  </span>
                  <div className="grow">
                    <div className="daymap-title">
                      {e.time && <span className="muted">{e.time} · </span>}
                      {e.title}
                      {e.kind === 'hotel' && <span className="muted"> · {i === 0 ? 'saída' : 'fim do dia'}</span>}
                    </div>
                    <div className="daymap-sub">
                      {locating === e.key ? (
                        <span className="muted">
                          <Loader2 size={12} className="spin" /> procurando no mapa…
                        </span>
                      ) : e.place ? (
                        <span className="muted" title={e.place.label}>
                          {e.kind === 'move' && <>{moveLabel(e)} · </>}
                          <MapPin size={12} /> {e.place.label}
                        </span>
                      ) : e.place === null ? (
                        e.kind === 'move' ? (
                          <span className="muted">{moveLabel(e)}</span>
                        ) : (
                          <span className="warn-text">Local não encontrado</span>
                        )
                      ) : e.query.length < 2 ? (
                        <span className="muted">Local não marcado</span>
                      ) : (
                        <span className="muted">aguardando…</span>
                      )}
                    </div>
                    {(
                      <div className="daymap-actions" onClick={(ev) => ev.stopPropagation()}>
                        <button className="link-btn small" onClick={() => setEditing(editing === e.key ? null : e.key)}>
                          {e.place ? 'Corrigir local' : 'Buscar local'}
                        </button>
                        {e.place !== null && (
                          <button className="link-btn small muted" onClick={() => savePlace(e, null)}>
                            Sem local
                          </button>
                        )}
                      </div>
                    )}
                    {editing === e.key && cityOf(e.stopIdx) && (
                      <PoiSearch
                        initial={e.query}
                        city={cityOf(e.stopIdx)!}
                        onPick={(p) => {
                          savePlace(e, p);
                          setEditing(null);
                        }}
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {route.length > 1 && (
            <div className="daymap-total">
              {mode === 'reta' ? (
                <>
                  Total ≈ <strong>{KM(total)}</strong> em linha reta · {route.length} pontos
                </>
              ) : routingBusy ? (
                <span className="muted">
                  <Loader2 size={12} className="spin" /> calculando o trajeto…
                </span>
              ) : mode === 'pe' ? (
                <>
                  Total a pé ≈ <strong>{MIN(totalTime)}</strong> · {KM(totalWalk)} · {route.length} pontos
                </>
              ) : (
                <>
                  Total em deslocamentos ≈ <strong>{MIN(totalTime)}</strong> · {route.length} pontos
                </>
              )}
            </div>
          )}
          {canPois && route.length > 0 && (
            <div className="daymap-pois">
              <label className="daymap-pois-head">
                <input type="checkbox" checked={showPois} onChange={(e) => setShowPois(e.target.checked)} />
                <Sparkles size={14} /> Atrações perto do trajeto
                {showPois && poisState === 'loading' && <Loader2 size={12} className="spin" />}
                {showPois && poisState === 'idle' && pois && <span className="muted"> · {pois.length}</span>}
              </label>
              {showPois && poisState === 'error' && (
                <p className="field-hint error-text">Não deu para buscar as atrações agora (servidor ocupado). Tente reabrir o mapa daqui a pouco.</p>
              )}
              {showPois && poisState === 'idle' && pois?.length === 0 && (
                <p className="field-hint">Nada que chame atenção a até {POI_RADIUS} m do caminho.</p>
              )}
              {showPois && !!pois?.length && (
                <ul className="daymap-poi-list">
                  {(allPois ? pois : pois.slice(0, 10)).map((p) => (
                    <li key={p.id} onClick={() => focusPoi(p)}>
                      <span className={'poi-star' + (p.notable ? ' notable' : '')}>★</span>
                      <span className="grow">
                        {p.name} <span className="muted">· {POI_KIND_LABEL[p.kind] ?? 'Atração'}</span>
                      </span>
                      {p.wiki && (
                        <a href={p.wiki} target="_blank" rel="noreferrer" title="Abrir na Wikipédia" onClick={(e) => e.stopPropagation()}>
                          <ExternalLink size={12} />
                        </a>
                      )}
                    </li>
                  ))}
                  {pois.length > 10 && (
                    <li className="muted" onClick={() => setAllPois(!allPois)}>
                      {allPois ? 'mostrar menos' : `ver todas (${pois.length})`}
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}
          {mode === 'transporte' && refDates.length > 0 && (
            <p className="field-hint">
              Os horários de transporte só são publicados para as próximas semanas, então o trajeto foi calculado com os horários
              de {refDates.map((d) => `${dayMonth(d)} (${weekday(d)})`).join(', ')}, mesmo dia da semana. Na viagem, as linhas
              devem ser as mesmas, mas confira os horários perto da data.
            </p>
          )}
          {offline && <p className="field-hint error-text">Sem conexão para procurar os lugares. Tente de novo mais tarde.</p>}
          <p className="field-hint">
            Os lugares são procurados no OpenStreetMap perto de {cityNames}. O trajeto liga os pontos em linha reta, na ordem
            dos horários (ou pelas ruas, em “A pé” e “Transporte”); nos deslocamentos, o ponto é o destino. Nos dias de viagem entre cidades entram a estação (ou aeroporto)
            de saída e a de chegada — use “Corrigir local” se a escolhida não for a certa. As estrelinhas são atrações do
            OpenStreetMap a até {POI_RADIUS} m do caminho feito a pé (as douradas têm página na Wikipédia).
          </p>
        </div>
        <div className={'daymap-map' + (editing ? ' picking' : '')} ref={mapEl} />
      </div>
    </Modal>
  );
}

function LegInfo({ straight, mode, r }: { straight: number; mode: RouteMode; r: LegRoute | undefined }) {
  if (mode === 'reta') return <div className="daymap-leg">↓ {KM(straight)} em linha reta</div>;
  if (!r)
    return (
      <div className="daymap-leg">
        <Loader2 size={11} className="spin" /> calculando trajeto…
      </div>
    );
  if (r.kind === 'curto') return <div className="daymap-leg">↓ mesmo lugar</div>;
  if (r.kind === 'erro')
    return <div className="daymap-leg">↓ {KM(straight)} em linha reta · <span className="warn-text">rota não encontrada</span></div>;
  if (r.kind === 'pe')
    return (
      <div className="daymap-leg">
        ↓ <Footprints size={11} /> {MIN(r.r.duration)} a pé · {KM(r.r.distance)}
      </div>
    );
  const t = r.r;
  const tz = legTz(t);
  const rides = t.legs.filter((l) => l.mode !== 'WALK');
  return (
    <div className="daymap-leg">
      ↓ <strong>{MIN(t.duration)}</strong> · {clock(t.start, tz)}–{clock(t.end, tz)}
      {rides.length === 0 && <> · <Footprints size={11} /> só a pé</>}
      {rides.length > 1 && <> · {rides.length - 1} {rides.length === 2 ? 'baldeação' : 'baldeações'}</>}
      {rides.length > 0 && (
        <ul className="daymap-transit">
          {t.legs.map((l, i) => (
            <TransitStep key={i} l={l} tz={tz} />
          ))}
        </ul>
      )}
    </div>
  );
}

function TransitStep({ l, tz }: { l: TransitLeg; tz: string | null }) {
  if (l.mode === 'WALK') {
    if (l.duration < 60) return null;
    return (
      <li className="muted">
        <Footprints size={11} /> {MIN(l.duration)} a pé{l.distance ? ` · ${KM(l.distance)}` : ''}
        {l.to && <> até {l.to}</>}
      </li>
    );
  }
  const bg = l.color ?? DEFAULT_LINE_COLOR;
  return (
    <li>
      <span className="line-badge" style={{ background: bg, color: l.textColor ?? '#0a1020' }}>
        {TRANSIT_MODE_LABEL[l.mode] ?? 'Linha'} {l.line}
      </span>{' '}
      {l.headsign && <span className="muted">sentido {l.headsign} · </span>}
      {clock(l.start, l.tz ?? tz)} {l.from} → {l.to}
      {l.stops ? <span className="muted"> · {l.stops} {l.stops === 1 ? 'parada' : 'paradas'}</span> : null}
    </li>
  );
}

function PoiSearch({ initial, city, onPick }: { initial: string; city: Place; onPick(p: GeoPoint): void }) {
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<PoiResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!storage.searchPoi || q.trim().length < 2) return;
    setBusy(true);
    try {
      setResults(await storage.searchPoi(q.trim(), city.lat, city.lon));
    } catch {
      setResults([]);
    }
    setBusy(false);
  };
  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="poi-search" onClick={(e) => e.stopPropagation()}>
      <div className="row gap-sm">
        <input
          className="inline-input"
          value={q}
          placeholder={`Lugar ou endereço em ${city.name}`}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && run()}
        />
        <button className="icon-btn ghost" title="Buscar" onClick={run}>
          {busy ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
        </button>
      </div>
      {results && (
        <ul className="poi-results">
          {results.length === 0 && <li className="muted small">Nada encontrado. Tente o nome em inglês ou o endereço.</li>}
          {results.map((r) => (
            <li key={`${r.lat},${r.lon}`} onClick={() => onPick({ lat: r.lat, lon: r.lon, label: [r.label, r.detail].filter(Boolean).join(', '), manual: true })}>
              <strong>{r.label}</strong>
              <small className="muted">{r.detail}</small>
            </li>
          ))}
        </ul>
      )}
      <p className="field-hint">Ou clique no mapa para marcar o ponto exato.</p>
    </div>
  );
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
