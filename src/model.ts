import type { Activity, AppData, BudgetCategory, Place, Stop, Transport, TransportMode, Trip } from './types';
import { diffDays, todayISO } from './utils/dates';
import { stateAt } from './utils/states';
import { HOME_CURRENCY, addTo, currencyForCountry, type MoneyBag } from './utils/currency';
import { geoDistance } from 'd3-geo';

export const uid = () => crypto.randomUUID().slice(0, 12);

export const TRAVELER_COLORS = ['#f5a524', '#4ea8f5', '#a78bfa', '#3ec28f', '#f472b6', '#f87171', '#2dd4bf'];

export const TRANSPORT_LABEL: Record<TransportMode, string> = {
  aviao: 'Avião',
  trem: 'Trem',
  onibus: 'Ônibus',
  carro: 'Carro',
  barco: 'Barco',
  outro: 'Outro',
};

export const STATUS_LABEL: Record<Place['status'], string> = {
  home: 'Casa',
  visited: 'Visitado',
  planned: 'Planejado',
};

export const BUDGET_LABEL: Record<BudgetCategory, string> = {
  transporte: 'Transporte',
  hospedagem: 'Hospedagem',
  passeios: 'Passeios',
  comida: 'Comida',
  outros: 'Outros',
};

export const nights = (s: Stop) => Math.max(0, diffDays(s.startDate, s.endDate));

export function tripRange(t: Trip): { start: string; end: string } {
  if (t.stops.length === 0) return { start: t.startDate, end: t.endDate };
  return { start: t.stops[0].startDate, end: t.stops[t.stops.length - 1].endDate };
}

export const tripNights = (t: Trip) => {
  const r = tripRange(t);
  return Math.max(0, diffDays(r.start, r.end));
};

export function placeMap(d: AppData): Map<string, Place> {
  return new Map(d.places.map((p) => [p.id, p]));
}

export const homePlace = (d: AppData) => d.places.find((p) => p.status === 'home');

export function tripCities(t: Trip, places: Map<string, Place>): string[] {
  return t.stops.map((s) => places.get(s.placeId)?.name ?? '?');
}

export const isTransportSet = (t?: Transport) => !!t?.mode;

/** Percentual de planejamento: checklist + hospedagens + transportes definidos */
export function tripProgress(t: Trip): number {
  let total = t.checklist.length;
  let done = t.checklist.filter((c) => c.done).length;
  if (t.stops.length > 0) {
    total += t.stops.length; // uma hospedagem por parada
    done += t.stops.filter((s) => s.lodging?.name).length;
    total += t.stops.length - 1; // transporte entre paradas
    done += t.stops.slice(0, -1).filter((s) => isTransportSet(s.transportToNext)).length;
    total += 2; // ida e volta
    done += (isTransportSet(t.outbound) ? 1 : 0) + (isTransportSet(t.inbound) ? 1 : 0);
  }
  return total === 0 ? 0 : Math.round((done / total) * 100);
}

/** Moeda local de uma parada: a escolhida, ou a do país da cidade */
export function stopCurrency(s: Stop, places: Map<string, Place>): string {
  if (s.currency) return s.currency;
  const p = places.get(s.placeId);
  return (p && currencyForCountry(stateAt(p.lon, p.lat)?.iso)) || HOME_CURRENCY;
}

/** Moeda efetiva de um custo: a do item ou, se vazia, o padrão do contexto */
export const costCurrency = (x: { currency?: string } | undefined, fallback: string) => x?.currency || fallback;

const activityCategory = (a: Activity): BudgetCategory =>
  a.kind === 'passeio'
    ? 'passeios'
    : a.kind === 'comida'
      ? 'comida'
      : a.kind === 'deslocamento'
        ? 'transporte'
        : a.kind === 'hospedagem'
          ? 'hospedagem'
          : 'outros';

export interface CityBudget {
  placeId: string;
  name: string;
  total: MoneyBag;
  sums: Partial<Record<BudgetCategory, MoneyBag>>;
}

/**
 * Gastos por cidade: hospedagem e atividades de cada cidade (a mesma cidade em
 * duas paradas soma junto). Transporte entre cidades, ida/volta e estimativas
 * não são de uma cidade só e ficam à parte, para o total bater com o orçamento.
 */
export function budgetByCity(t: Trip, places: Map<string, Place>) {
  const cities = new Map<string, CityBudget>();
  const between: MoneyBag = new Map();
  const extras: MoneyBag = new Map();
  const add = (c: CityBudget, cat: BudgetCategory, amount: number | undefined, cur: string) => {
    if (!amount) return;
    addTo((c.sums[cat] ??= new Map()), amount, cur);
    addTo(c.total, amount, cur);
  };
  addTo(between, t.outbound?.cost, costCurrency(t.outbound, HOME_CURRENCY));
  if (!t.roundTrip) addTo(between, t.inbound?.cost, costCurrency(t.inbound, HOME_CURRENCY));
  for (const s of t.stops) {
    const local = stopCurrency(s, places);
    let c = cities.get(s.placeId);
    if (!c) {
      c = { placeId: s.placeId, name: places.get(s.placeId)?.name ?? '?', total: new Map(), sums: {} };
      cities.set(s.placeId, c);
    }
    add(c, 'hospedagem', s.lodging?.cost, costCurrency(s.lodging, local));
    for (const a of s.activities) add(c, activityCategory(a), a.cost, costCurrency(a, local));
    addTo(between, s.transportToNext?.cost, costCurrency(s.transportToNext, local));
  }
  const loose: MoneyBag = new Map();
  for (const e of t.expenses ?? []) {
    const s = e.stopId ? t.stops.find((x) => x.id === e.stopId) : undefined;
    const c = s && cities.get(s.placeId);
    if (c) add(c, e.category, e.amount, e.currency);
    else addTo(loose, e.amount, e.currency);
  }
  for (const v of Object.values(t.estimates)) if (v) addTo(extras, v.amount, v.currency);
  return { cities: [...cities.values()], between, loose, extras };
}

/** Orçamento separado por moeda (sem conversão) */
export function budget(t: Trip, places: Map<string, Place>) {
  const sums: Record<BudgetCategory, MoneyBag> = {
    transporte: new Map(),
    hospedagem: new Map(),
    passeios: new Map(),
    comida: new Map(),
    outros: new Map(),
  };
  addTo(sums.transporte, t.outbound?.cost, costCurrency(t.outbound, HOME_CURRENCY));
  if (!t.roundTrip) addTo(sums.transporte, t.inbound?.cost, costCurrency(t.inbound, HOME_CURRENCY));
  for (const s of t.stops) {
    const local = stopCurrency(s, places);
    addTo(sums.hospedagem, s.lodging?.cost, costCurrency(s.lodging, local));
    addTo(sums.transporte, s.transportToNext?.cost, costCurrency(s.transportToNext, local));
    for (const a of s.activities) addTo(sums[activityCategory(a)], a.cost, costCurrency(a, local));
  }
  for (const e of t.expenses ?? []) addTo(sums[e.category], e.amount, e.currency);
  for (const [k, v] of Object.entries(t.estimates)) if (v) addTo(sums[k as BudgetCategory], v.amount, v.currency);
  const total: MoneyBag = new Map();
  for (const bag of Object.values(sums)) for (const [c, v] of bag) addTo(total, v, c);
  return { sums, total };
}

/** Viagens cujas datas se sobrepõem a esta */
export function overlapping(t: Trip, all: Trip[]): { trip: Trip; start: string; end: string }[] {
  const a = tripRange(t);
  const out: { trip: Trip; start: string; end: string }[] = [];
  for (const o of all) {
    if (o.id === t.id) continue;
    const b = tripRange(o);
    const start = a.start > b.start ? a.start : b.start;
    const end = a.end < b.end ? a.end : b.end;
    if (start < end) out.push({ trip: o, start, end });
  }
  return out;
}

export const isUpcoming = (t: Trip, today = todayISO()) => tripRange(t).end >= today;

export function sortedTrips(trips: Trip[]) {
  return [...trips].sort((a, b) => tripRange(a).start.localeCompare(tripRange(b).start));
}

export function stats(d: AppData) {
  const seen = d.places.filter((p) => p.status !== 'planned');
  return {
    countries: new Set(seen.map((p) => normalize(p.country))).size,
    cities: seen.length,
    planned: d.places.filter((p) => p.status === 'planned').length,
  };
}

/** Próxima passagem por um lugar em alguma viagem futura */
export function nextVisit(placeId: string, trips: Trip[]): { trip: Trip; stop: Stop } | null {
  const today = todayISO();
  let best: { trip: Trip; stop: Stop } | null = null;
  for (const trip of trips) {
    for (const stop of trip.stops) {
      if (stop.placeId !== placeId || stop.endDate < today) continue;
      if (!best || stop.startDate < best.stop.startDate) best = { trip, stop };
    }
  }
  return best;
}

/** Viajantes presentes a partir de uma parada */
export function travelersAt(t: Trip, stopIndex: number) {
  return t.travelers.filter((tr) => {
    if (!tr.joinsAtStopId) return true;
    const idx = t.stops.findIndex((s) => s.id === tr.joinsAtStopId);
    return idx === -1 || idx <= stopIndex;
  });
}

export function joinListLabel(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

export const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?';

export function fmtCoord(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'L' : 'O'}`;
}

export function normalize(s: string) {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

/**
 * Estados visitados: os que têm um lugar visitado (ou a casa) + os marcados à mão.
 * Devolve, para cada estado, os lugares que o tornam visitado e se foi marcado à mão.
 */
export function visitedStates(d: AppData): Map<string, { places: string[]; manual: boolean }> {
  const out = new Map<string, { places: string[]; manual: boolean }>();
  for (const p of d.places) {
    if (p.status === 'planned') continue;
    const s = stateAt(p.lon, p.lat);
    if (!s) continue;
    const e = out.get(s.key) ?? { places: [], manual: false };
    e.places.push(p.name);
    out.set(s.key, e);
  }
  for (const key of d.visitedStates ?? []) {
    const e = out.get(key) ?? { places: [], manual: false };
    e.manual = true;
    out.set(key, e);
  }
  return out;
}

/** Países visitados (pelos lugares visitados e pela casa), com os lugares de cada um */
export function visitedCountries(d: AppData): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of d.places) {
    if (p.status === 'planned') continue;
    const key = stateAt(p.lon, p.lat)?.countryKey;
    if (!key) continue;
    out.set(key, [...(out.get(key) ?? []), p.name]);
  }
  return out;
}

const KM = 6371;

/**
 * Lugar já cadastrado com o mesmo nome no mesmo país (ou a menos de 50 km):
 * é duplicata e não pode ser cadastrado de novo.
 */
export function findDuplicatePlace(
  places: Place[],
  cand: { name: string; country: string; lat: number; lon: number },
  ignoreId?: string,
): Place | undefined {
  const n = normalize(cand.name);
  const c = normalize(cand.country);
  if (!n) return undefined;
  return places.find((p) => {
    if (p.id === ignoreId || normalize(p.name) !== n) return false;
    return (!!c && normalize(p.country) === c) || distanceKm(p, cand) < 50;
  });
}

/**
 * Lugar com outro nome muito perto (< 2 km). Pode ser o mesmo lugar com nome
 * diferente ("Amsterdam" x "Amsterdã") ou um bairro/balneário vizinho ("Caiobá" x
 * "Matinhos"), então só gera um aviso, sem bloquear.
 */
export function findNearbyPlace(
  places: Place[],
  cand: { name: string; lat: number; lon: number },
  ignoreId?: string,
): { place: Place; km: number } | undefined {
  let best: { place: Place; km: number } | undefined;
  for (const p of places) {
    if (p.id === ignoreId) continue;
    const km = distanceKm(p, cand);
    if (km < 2 && (!best || km < best.km)) best = { place: p, km };
  }
  return best;
}

const distanceKm = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  geoDistance([a.lon, a.lat], [b.lon, b.lat]) * KM;

/** Volta como deve ser exibida: numa passagem de ida e volta, usa o código e os comprovantes da ida */
export function inboundView(t: Trip): Transport | undefined {
  if (!t.roundTrip || !t.inbound) return t.inbound;
  return { ...t.inbound, ref: t.outbound?.ref, attachments: t.outbound?.attachments };
}

/* ── Gastos (planilha por moeda) ── */

export type ExpenseOpen =
  | { kind: 'outbound' }
  | { kind: 'inbound' }
  | { kind: 'next'; stopId: string }
  | { kind: 'lodging'; stopId: string }
  | { kind: 'activity'; stopId: string; activityId: string }
  | { kind: 'expense'; expenseId: string };

export interface ExpenseRow {
  key: string;
  category: BudgetCategory;
  /** data para ordenar dentro da categoria */
  date: string;
  label: string;
  /** texto sem o nome da cidade, para quando a cidade já aparece numa divisória */
  title?: string;
  /** undefined = valor ainda não lançado */
  amount?: number;
  notes?: string;
  currency: string;
  stopId?: string;
  open: ExpenseOpen;
}

/**
 * Cada gasto da viagem numa linha: passagens, hospedagens, transportes entre
 * cidades e atividades com valor. Hospedagens e transportes aparecem mesmo sem
 * valor (ficam como pendentes); atividades só quando têm valor lançado.
 */
export function expenseRows(t: Trip, places: Map<string, Place>, home?: Place) {
  const rows: ExpenseRow[] = [];
  const name = (s: Stop) => places.get(s.placeId)?.name ?? '?';
  const first = t.stops[0];
  const last = t.stops[t.stops.length - 1];
  const modeLabel = (x?: Transport) => (x?.mode ? TRANSPORT_LABEL[x.mode] : 'Transporte');
  if (first) {
    rows.push({
      key: 'out',
      category: 'transporte',
      date: t.outbound?.date ?? first.startDate,
      label: `${modeLabel(t.outbound)} ${t.roundTrip ? 'ida e volta' : 'de ida'}: ${home?.name ?? 'Casa'} → ${name(first)}`,
      amount: t.outbound?.cost,
      notes: t.outbound?.notes,
      currency: costCurrency(t.outbound, HOME_CURRENCY),
      open: { kind: 'outbound' },
    });
    if (!t.roundTrip)
      rows.push({
        key: 'in',
        category: 'transporte',
        date: t.inbound?.date ?? last.endDate,
        label: `${modeLabel(t.inbound)} de volta: ${name(last)} → ${home?.name ?? 'Casa'}`,
        amount: t.inbound?.cost,
        notes: t.inbound?.notes,
        currency: costCurrency(t.inbound, HOME_CURRENCY),
        open: { kind: 'inbound' },
      });
  }
  t.stops.forEach((s, i) => {
    const local = stopCurrency(s, places);
    rows.push({
      key: 'l' + s.id,
      category: 'hospedagem',
      date: s.startDate,
      label: `Hospedagem em ${name(s)}${s.lodging?.name ? ` · ${s.lodging.name}` : ''}`,
      amount: s.lodging?.cost,
      notes: s.lodging?.notes,
      currency: costCurrency(s.lodging, local),
      stopId: s.id,
      open: { kind: 'lodging', stopId: s.id },
    });
    const next = t.stops[i + 1];
    if (next)
      rows.push({
        key: 't' + s.id,
        category: 'transporte',
        date: s.transportToNext?.date ?? s.endDate,
        label: `${modeLabel(s.transportToNext)} de ${name(s)} para ${name(next)}`,
        amount: s.transportToNext?.cost,
        notes: s.transportToNext?.notes,
        currency: costCurrency(s.transportToNext, local),
        stopId: s.id,
        open: { kind: 'next', stopId: s.id },
      });
    for (const a of s.activities) {
      if (a.cost === undefined || a.cost === null) continue;
      rows.push({
        key: 'a' + a.id,
        category: activityCategory(a),
        date: a.date + (a.time ?? '99'),
        label: `${name(s)}: ${a.title}`,
        title: a.title,
        amount: a.cost,
        notes: a.notes,
        currency: costCurrency(a, local),
        stopId: s.id,
        open: { kind: 'activity', stopId: s.id, activityId: a.id },
      });
    }
  });
  for (const e of t.expenses ?? []) {
    const s = e.stopId ? t.stops.find((x) => x.id === e.stopId) : undefined;
    rows.push({
      key: 'e' + e.id,
      category: e.category,
      date: e.date ?? s?.startDate ?? '9999',
      label: s ? `${name(s)}: ${e.description}` : e.description,
      title: e.description,
      amount: e.amount,
      notes: e.notes,
      currency: e.currency,
      stopId: s?.id,
      open: { kind: 'expense', expenseId: e.id },
    });
  }
  const order: BudgetCategory[] = ['transporte', 'hospedagem', 'passeios', 'comida', 'outros'];
  // passeios ficam agrupados por cidade, na ordem do roteiro
  const stopIdx = (r: ExpenseRow) => {
    const i = r.stopId ? t.stops.findIndex((x) => x.id === r.stopId) : -1;
    return i < 0 ? Infinity : i;
  };
  rows.sort(
    (a, b) =>
      order.indexOf(a.category) - order.indexOf(b.category) ||
      (a.category === 'passeios' ? stopIdx(a) - stopIdx(b) : 0) ||
      a.date.localeCompare(b.date),
  );
  return rows;
}

/** Moedas da planilha: reais primeiro, depois as moedas das paradas e as usadas nos gastos */
export function expenseCurrencies(t: Trip, places: Map<string, Place>, rows: ExpenseRow[]): string[] {
  const set = new Set<string>([HOME_CURRENCY]);
  for (const s of t.stops) set.add(stopCurrency(s, places));
  for (const r of rows) set.add(r.currency);
  return [...set];
}
