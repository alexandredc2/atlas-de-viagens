export type PlaceStatus = 'home' | 'visited' | 'planned';

export interface Place {
  id: string;
  name: string;
  country: string;
  /** estado / província / região */
  region?: string;
  lat: number;
  lon: number;
  status: PlaceStatus;
  highlights: string[];
  notes: string;
}

export type ActivityKind = 'passeio' | 'comida' | 'hospedagem' | 'compras' | 'deslocamento' | 'outro';

/** Deslocamento dentro da cidade */
export type LocalMode = 'metro' | 'onibus' | 'trem' | 'uber' | 'pe' | 'bicicleta' | 'barco' | 'outro';

export interface Activity {
  id: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM (início)
  endTime?: string; // HH:MM (fim, opcional)
  kind: ActivityKind;
  title: string;
  cost?: number;
  /** moeda do custo (ISO 4217); vazio = moeda local da parada */
  currency?: string;
  notes?: string;
  /** meio de transporte, quando o tipo é deslocamento */
  localMode?: LocalMode;
  /** foto ou imagem (opcional) */
  image?: Attachment;
  /** ingressos / comprovantes da reserva (PDF ou imagem) */
  attachments?: Attachment[];
  /** local no mapa; null = não tem local (não procurar de novo) */
  place?: GeoPoint | null;
}

/** Ponto no mapa (lugar de uma atividade ou hotel) */
export interface GeoPoint {
  lat: number;
  lon: number;
  label: string;
  /** marcado/corrigido à mão no mapa do dia: não é descartado se o nome mudar */
  manual?: boolean;
}

/** Comprovante anexado (cópia guardada na pasta de anexos do app) */
export interface Attachment {
  id: string;
  /** nome original do arquivo */
  name: string;
  /** nome do arquivo guardado */
  file: string;
}

export interface Lodging {
  name: string;
  /** local no mapa; null = não encontrado */
  place?: GeoPoint | null;
  attachments?: Attachment[];
  address?: string;
  ref?: string;
  cost?: number;
  /** moeda do custo; vazio = moeda local da parada */
  currency?: string;
  notes?: string;
}

export type TransportMode = 'aviao' | 'trem' | 'onibus' | 'carro' | 'barco' | 'outro';

export interface Transport {
  mode?: TransportMode;
  attachments?: Attachment[];
  /** saída (do ponto A) */
  date?: string;
  time?: string;
  /** chegada (no ponto B) */
  arrivalDate?: string;
  arrivalTime?: string;
  ref?: string;
  cost?: number;
  /** moeda do custo; vazio = moeda local da parada de origem (ou R$ na ida/volta) */
  currency?: string;
  notes?: string;
  /** estação/aeroporto de saída e de chegada no mapa do dia; null = sem local */
  fromPlace?: GeoPoint | null;
  toPlace?: GeoPoint | null;
}

export interface Stop {
  id: string;
  placeId: string;
  startDate: string;
  endDate: string;
  /** moeda local (ISO 4217); vazio = deduzida pelo país */
  currency?: string;
  lodging?: Lodging;
  transportToNext?: Transport;
  activities: Activity[];
}

export interface Traveler {
  id: string;
  name: string;
  color: string;
  /** parada em que a pessoa entra na viagem (vazio = desde o início) */
  joinsAtStopId?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export type BudgetCategory = 'transporte' | 'hospedagem' | 'passeios' | 'comida' | 'outros';

export interface Money {
  amount: number;
  currency: string;
}

/** Gasto lançado direto na aba Gastos (sem ser hospedagem, transporte ou atividade) */
export interface Expense {
  id: string;
  description: string;
  amount: number;
  currency: string;
  category: BudgetCategory;
  /** cidade do gasto (vazio = da viagem toda) */
  stopId?: string;
  date?: string;
  /** observações (ex.: link de compra do ingresso) */
  notes?: string;
}

export interface Trip {
  id: string;
  name: string;
  /** usadas quando a viagem ainda não tem paradas */
  startDate: string;
  endDate: string;
  travelers: Traveler[];
  stops: Stop[];
  checklist: ChecklistItem[];
  outbound?: Transport;
  inbound?: Transport;
  /**
   * Ida e volta compradas juntas: valor, código e comprovantes ficam na ida
   * e valem para os dois trechos (o valor entra uma vez só no orçamento).
   */
  roundTrip?: boolean;
  /** estimativas extras por categoria, somadas aos custos lançados */
  estimates: Partial<Record<BudgetCategory, Money>>;
  /** gastos avulsos lançados na aba Gastos */
  expenses?: Expense[];
  /** cotação média paga: quantos reais por 1 unidade de cada moeda */
  rates?: Record<string, number>;
  /** linhas da aba Gastos com valor ainda chutado/não comprado (chaves das linhas: 'a<id>', 'l<stopId>', 'out'…) */
  unconfirmed?: string[];
  notes: string;
}

export interface AppData {
  version: 1;
  places: Place[];
  trips: Trip[];
  /** estados marcados à mão como visitados (além dos que têm lugares visitados) */
  visitedStates?: string[];
}
