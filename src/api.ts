import type { AppData, Attachment, Trip } from './types';
import { regionAt } from './utils/states';
import { openAttachmentWeb, readAttachmentBytes, replaceAttachments } from './web/attachments';
import { poisNearRoute, routeTransit, routeWalk, searchPoi } from './web/services';

export interface ImageResult {
  title: string;
  /** imagem que será baixada (~1280 px) */
  full: string;
  /** miniatura para a escolha */
  thumb: string;
  author: string;
  license: string;
  page: string;
}

export interface PoiResult {
  label: string;
  detail: string;
  lat: number;
  lon: number;
}

export interface LatLon {
  lat: number;
  lon: number;
}

/** rota a pé pelas ruas */
export interface WalkRoute {
  /** segundos */
  duration: number;
  /** metros */
  distance: number;
  coords: [number, number][];
}

/** um trecho de uma rota de transporte público (a pé, metrô, ônibus…) */
export interface TransitLeg {
  /** WALK, BUS, TRAM, SUBWAY, METRO, RAIL, REGIONAL_RAIL, FERRY… */
  mode: string;
  line: string;
  headsign: string;
  color: string | null;
  textColor: string | null;
  from: string;
  to: string;
  /** ISO (UTC) */
  start: string;
  end: string;
  tz: string | null;
  duration: number;
  distance: number | null;
  /** quantas paradas */
  stops: number | null;
  coords: [number, number][];
}

export interface TransitRoute {
  duration: number;
  start: string;
  end: string;
  transfers: number;
  /** dia usado para consultar os horários (pode ser outro, se a viagem estiver longe) */
  referenceDate: string;
  legs: TransitLeg[];
}

/** atração perto do trajeto do dia */
export interface NearbyPoi {
  id: string;
  name: string;
  /** museum, viewpoint, monument, castle, park… */
  kind: string;
  lat: number;
  lon: number;
  /** tem página na Wikipédia/Wikidata (costuma ser mais conhecido) */
  notable: boolean;
  wiki: string | null;
  website: string | null;
}

export interface GeoResult {
  name: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
}

interface DesktopApi {
  load(): Promise<string | null>;
  save(json: string): Promise<void>;
  dataPath(): Promise<string>;
  exportData(json: string): Promise<boolean>;
  importData(): Promise<string | null>;
  /** gera o pacote (dados + anexos) para abrir na versão de celular */
  exportMobile?(json: string): Promise<boolean>;
  searchPlaces(q: string): Promise<GeoResult[]>;
  searchPoi?(q: string, lat: number, lon: number): Promise<PoiResult[]>;
  /** null = não há rota */
  routeWalk?(a: LatLon, b: LatLon): Promise<WalkRoute | null>;
  routeTransit?(a: LatLon, b: LatLon, when: { date: string; time?: string; arriveBy?: boolean }): Promise<TransitRoute | null>;
  /** atrações (OpenStreetMap) a até `radius` metros das linhas [[lat, lon], …] */
  poisNearRoute?(lines: [number, number][][], radius: number): Promise<NearbyPoi[]>;
  pickAttachments?(kind?: 'doc' | 'image'): Promise<Attachment[]>;
  /** devolve '' quando abriu, ou a mensagem de erro */
  openAttachment?(file: string): Promise<string>;
  /** bytes de um PDF anexado (null = não deu) */
  readAttachment?(file: string): Promise<Uint8Array | null>;
  gcAttachments?(used: string[]): Promise<number>;
  searchImages?(query: string, fallback?: string): Promise<ImageResult[]>;
  downloadImage?(url: string, title: string): Promise<Attachment>;
}

declare global {
  interface Window {
    api?: DesktopApi;
  }
}

const LS_KEY = 'atlas-viagens-dados';

/** Rodando no app desktop (Electron) ou como página/app de celular */
export const isDesktop = !!window.api;

/** Fora do Electron (versão de celular, ou Vite aberto no navegador): localStorage + serviços chamados direto */
export const storage: DesktopApi = window.api ?? {
  load: async () => localStorage.getItem(LS_KEY),
  save: async (json) => localStorage.setItem(LS_KEY, json),
  dataPath: async () => 'localStorage do navegador',
  exportData: async (json) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = 'atlas-viagens.json';
    a.click();
    return true;
  },
  importData: async () => null,
  searchPoi,
  routeWalk,
  routeTransit,
  poisNearRoute,
  openAttachment: openAttachmentWeb,
  readAttachment: readAttachmentBytes,
  searchPlaces: async (q) => {
    const url =
      'https://nominatim.openstreetmap.org/search?' +
      new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', limit: '8', featureType: 'settlement', 'accept-language': 'pt-BR,pt' });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { name: string; lat: string; lon: string; address?: Record<string, string> }[];
    return json.map((r) => ({
      name: r.name,
      region: r.address?.state ?? '',
      country: r.address?.country ?? '',
      lat: Number(r.lat),
      lon: Number(r.lon),
    }));
  },
};

/** Preenche (sem sobrescrever) o estado de cada lugar a partir das coordenadas */
export function fillRegions(d: AppData): AppData {
  for (const p of d.places) if (p.region === undefined) p.region = regionAt(p.lon, p.lat)?.name ?? '';
  return d;
}

/**
 * Antes de existir moeda por item, todos os custos eram em reais:
 * marca esses custos como BRL para não virarem libra/euro sem querer.
 */
function migrateCurrencies(t: Trip) {
  const fix = (x?: { cost?: number; currency?: string }) => {
    if (x && x.cost != null && !x.currency) x.currency = 'BRL';
  };
  fix(t.outbound);
  fix(t.inbound);
  for (const s of t.stops) {
    fix(s.lodging);
    fix(s.transportToNext);
    s.activities.forEach(fix);
  }
  const est = t.estimates as Record<string, unknown>;
  for (const k of Object.keys(est)) {
    if (typeof est[k] === 'number') est[k] = { amount: est[k], currency: 'BRL' };
  }
}

/** Checa a estrutura básica e preenche campos que faltarem */
export function validateData(raw: unknown): AppData | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<AppData>;
  if (d.version !== 1 || !Array.isArray(d.places) || !Array.isArray(d.trips)) return null;
  for (const t of d.trips) {
    t.travelers ??= [];
    t.stops ??= [];
    t.checklist ??= [];
    t.estimates ??= {};
    t.notes ??= '';
    for (const s of t.stops) s.activities ??= [];
    migrateCurrencies(t);
  }
  for (const p of d.places) {
    p.highlights ??= [];
    p.notes ??= '';
  }
  if (!Array.isArray(d.visitedStates)) d.visitedStates = [];
  fillRegions(d as AppData);
  return d as AppData;
}

/** Anexos só existem no app desktop (precisam copiar arquivos para o disco) */
export const canAttach = !!window.api?.pickAttachments;

/** Todos os arquivos de anexo usados nos dados */
export function usedAttachments(d: AppData): string[] {
  const out: string[] = [];
  const add = (x?: { attachments?: Attachment[] }) => x?.attachments?.forEach((a) => out.push(a.file));
  for (const t of d.trips) {
    add(t.outbound);
    add(t.inbound);
    for (const s of t.stops) {
      add(s.lodging);
      add(s.transportToNext);
      for (const a of s.activities) {
        if (a.image) out.push(a.image.file);
        add(a);
      }
    }
  }
  return out;
}

/** Pacote gerado no computador para a versão de celular: dados + anexos (base64) num arquivo só */
export interface MobilePackage {
  formato: 'atlas-viagens-pacote';
  versao: 1;
  criadoEm: string;
  dados: unknown;
  anexos: Record<string, string>;
}

/** Lê um pacote (ou um backup .json comum) e guarda os anexos neste aparelho */
export async function importPackage(txt: string): Promise<{ data: AppData; anexos: number }> {
  const raw = JSON.parse(txt);
  const isPkg = raw?.formato === 'atlas-viagens-pacote';
  const data = validateData(isPkg ? raw.dados : raw);
  if (!data) throw new Error('formato desconhecido');
  const anexos = isPkg && raw.anexos && typeof raw.anexos === 'object' ? await replaceAttachments(raw.anexos) : 0;
  return { data, anexos };
}
