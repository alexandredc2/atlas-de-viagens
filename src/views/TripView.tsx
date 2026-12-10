import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  CalendarRange,
  BedDouble,
  Bus,
  Car,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleDashed,
  Map as MapIcon,
  MoveRight,
  Paperclip,
  Ticket,
  Pencil,
  Plane,
  Plus,
  Ship,
  Train,
  X,
} from 'lucide-react';
import { useStore } from '../store';
import { usePhone } from '../utils/usePhone';
import type { Attachment, BudgetCategory, Place, Stop, Transport, TransportMode, Trip } from '../types';
import {
  BUDGET_LABEL,
  budget,
  budgetByCity,
  costCurrency,
  expenseCurrencies,
  expenseRows,
  type ExpenseOpen,
  homePlace,
  inboundView,
  joinListLabel,
  nights,
  placeMap,
  stopCurrency,
  travelersAt,
  tripNights,
  tripRange,
  uid,
  TRANSPORT_LABEL,
} from '../model';
import { dateRange, dayMonth, durationMin, fmtDuration, plural, rangeArrow, rangeDash, weekday } from '../utils/dates';
import { RouteMap, type RoutePoint } from '../components/RouteMap';
import { DayMap } from '../components/DayMap';
import { HOME_CURRENCY, currencyName, currencySymbol, fmtBag, fmtMoney } from '../utils/currency';
import { Avatars, NumberInput, imageUrl, openAttachment } from '../components/ui';
import {
  ACTIVITY_KIND_LABEL,
  LOCAL_MODE_LABEL,
  ActivityForm,
  EstimatesForm,
  ExpenseForm,
  LodgingForm,
  StopForm,
  TransportForm,
  TripForm,
  type TransportTarget,
} from '../components/forms';

type ModalState =
  | { kind: 'trip' }
  | { kind: 'stop'; stopId?: string }
  | { kind: 'activity'; stopId: string; activityId?: string; date?: string }
  | { kind: 'lodging'; stopId: string }
  | { kind: 'transport'; target: TransportTarget; title: string; defaultDate?: string }
  | { kind: 'estimates' }
  | { kind: 'expense'; expenseId?: string; stopId?: string }
  | { kind: 'daymap'; date: string };

type Tab = 'dias' | 'mapa' | 'reservas' | 'gastos';

const TAB_LABEL: Record<Tab, string> = { dias: 'Dias', mapa: 'Mapa', reservas: 'Reservas', gastos: 'Gastos' };

const MODE_ICON: Record<TransportMode, typeof Plane> = {
  aviao: Plane,
  trem: Train,
  onibus: Bus,
  carro: Car,
  barco: Ship,
  outro: MoveRight,
};

function transportSummary(t?: Transport) {
  if (!t?.mode) return 'modo a definir';
  const arrival =
    t.arrivalTime &&
    `chegada ${t.arrivalTime}${t.arrivalDate && t.date && t.arrivalDate !== t.date ? ` (${dayMonth(t.arrivalDate)})` : ''}`;
  return [TRANSPORT_LABEL[t.mode], t.time && `saída ${t.time}`, arrival, t.ref].filter(Boolean).join(' · ');
}

export function TripView({ tripId, stopId }: { tripId: string; stopId?: string }) {
  const { data, setView } = useStore();
  const [tab, setTab] = useState<Tab>('dias');
  const [modal, setModal] = useState<ModalState | null>(null);
  const trip = data.trips.find((t) => t.id === tripId);

  // celular (uma coluna só): ao escolher uma parada, rola até o conteúdo dela
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (window.matchMedia('(max-width: 760px)').matches) mainRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [stopId]);

  if (!trip) {
    return (
      <div className="empty-page">
        <p>Viagem não encontrada.</p>
        <button className="btn" onClick={() => setView({ name: 'trips' })}>
          Ver todas as viagens
        </button>
      </div>
    );
  }

  const places = placeMap(data);
  const home = homePlace(data);
  const found = trip.stops.findIndex((s) => s.id === stopId);
  // sem parada escolhida = visão da viagem completa
  const overview = found < 0;
  const idx = Math.max(0, found);
  const stop: Stop | undefined = overview ? undefined : trip.stops[idx];
  const place = stop ? places.get(stop.placeId) : undefined;
  const pname = (s?: Stop) => (s ? places.get(s.placeId)?.name ?? '?' : '');
  const selectStop = (id: string) => setView({ name: 'trip', tripId, stopId: id });
  const showOverview = () => setView({ name: 'trip', tripId });

  const openTransport = (target: TransportTarget, title: string, defaultDate?: string) =>
    setModal({ kind: 'transport', target, title, defaultDate });
  const openNext = (s: Stop, i: number) =>
    openTransport({ kind: 'next', stopId: s.id }, `${pname(s)} → ${pname(trip.stops[i + 1])}`, s.endDate);
  const openOutbound = () =>
    trip.stops[0] && openTransport({ kind: 'outbound' }, `Ida · ${home?.name ?? 'Casa'} → ${pname(trip.stops[0])}`, trip.stops[0].startDate);
  const openInbound = () => {
    const last = trip.stops[trip.stops.length - 1];
    if (last) openTransport({ kind: 'inbound' }, `Volta · ${pname(last)} → ${home?.name ?? 'Casa'}`, last.endDate);
  };

  /** ações que os itens de um dia abrem, para a parada de índice i */
  const openersFor = (i: number) => {
    const st = trip.stops[i];
    return {
      lodging: () => setModal({ kind: 'lodging', stopId: st.id }),
      next: () => openNext(st, i),
      prev: () => i > 0 && openNext(trip.stops[i - 1], i - 1),
      outbound: openOutbound,
      inbound: openInbound,
      activity: (id: string) => setModal({ kind: 'activity', stopId: st.id, activityId: id }),
    };
  };

  const openExpense = (o: ExpenseOpen) => {
    if (o.kind === 'outbound') return openOutbound();
    if (o.kind === 'inbound') return openInbound();
    if (o.kind === 'expense') return setModal({ kind: 'expense', expenseId: o.expenseId });
    if (o.kind === 'lodging') return setModal({ kind: 'lodging', stopId: o.stopId });
    if (o.kind === 'activity') return setModal({ kind: 'activity', stopId: o.stopId, activityId: o.activityId });
    const i = trip.stops.findIndex((x) => x.id === o.stopId);
    if (i >= 0) openNext(trip.stops[i], i);
  };

  const points: RoutePoint[] = trip.stops
    .map((s) => ({ s, p: places.get(s.placeId) }))
    .filter((x): x is { s: Stop; p: Place } => !!x.p)
    .map(({ s, p }) => ({ id: s.id, lon: p.lon, lat: p.lat, label: p.name, active: s.id === stop?.id }));

  return (
    <div className="trip">
      {/* ── Paradas ── */}
      <aside className="panel left">
        <button className="back" onClick={() => setView({ name: 'trips' })}>
          <ArrowLeft size={15} /> Todas as viagens
        </button>
        <div className="title-row">
          <h1 className="title">{trip.name}</h1>
          <button className="icon-btn ghost" title="Editar viagem" onClick={() => setModal({ kind: 'trip' })}>
            <Pencil size={16} />
          </button>
        </div>
        <TripDates trip={trip} />
        <TravelersLine trip={trip} places={places} onEdit={() => setModal({ kind: 'trip' })} />

        <p className="section-label">Paradas</p>
        {trip.stops.length > 0 && (
          <button className={'stop-item overview-item' + (overview ? ' active' : '')} onClick={showOverview}>
            <span className="num">
              <CalendarRange size={16} />
            </span>
            <span className="stop-text">
              <strong>Viagem completa</strong>
              <small>Todos os dias e reservas</small>
            </span>
            <span className="nights">{plural(tripNights(trip), 'noite', 'noites')}</span>
          </button>
        )}
        <div className="stops">
          {home && trip.stops.length > 0 && (
            <TransportChip t={trip.outbound} label={`Ida de ${home.name}`} onClick={openOutbound} />
          )}
          {trip.stops.map((s, i) => (
            <div key={s.id}>
              <button className={'stop-item' + (s.id === stop?.id ? ' active' : '')} onClick={() => selectStop(s.id)}>
                <span className="num">{i + 1}</span>
                <span className="stop-text">
                  <strong>{pname(s)}</strong>
                  <small>{rangeDash(s.startDate, s.endDate)}</small>
                </span>
                <span className="nights">{plural(nights(s), 'noite', 'noites')}</span>
              </button>
              {i < trip.stops.length - 1 && (
                <TransportChip t={s.transportToNext} label={`Transporte até ${pname(trip.stops[i + 1])}`} onClick={() => openNext(s, i)} />
              )}
            </div>
          ))}
          {home && trip.stops.length > 0 && (
            <TransportChip t={trip.inbound} label={`Volta para ${home.name}`} onClick={openInbound} />
          )}
        </div>
        <button className="add-stop" onClick={() => setModal({ kind: 'stop' })}>
          + Adicionar parada
        </button>
      </aside>

      {/* ── Parada selecionada ── */}
      <section className="trip-main" ref={mainRef}>
        {overview && trip.stops.length > 0 ? (
          <>
            <header className="stop-head">
              <div>
                <p className="eyebrow blue">
                  Viagem completa · {plural(trip.stops.length, 'parada', 'paradas')}
                </p>
                <h1 className="big-title">{trip.name}</h1>
                <p className="muted">
                  {rangeArrow(tripRange(trip).start, tripRange(trip).end)} · {plural(tripNights(trip), 'noite', 'noites')}
                </p>
              </div>
              <div className="tabs">
                {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
                  <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                    {TAB_LABEL[t]}
                  </button>
                ))}
              </div>
            </header>
            {tab === 'dias' && (
              <OverviewDays
                trip={trip}
                places={places}
                home={home}
                openersFor={openersFor}
                onAdd={(stopId, date) => setModal({ kind: 'activity', stopId, date })}
                onCity={selectStop}
                onMap={(date) => setModal({ kind: 'daymap', date })}
              />
            )}
            {tab === 'mapa' && <RouteMap className="big-map card" points={points} showLabels onPick={selectStop} />}
            {tab === 'reservas' && (
              <Reservations
                trip={trip}
                places={places}
                home={home}
                onLodging={(id) => setModal({ kind: 'lodging', stopId: id })}
                onActivity={(stopId, activityId) => setModal({ kind: 'activity', stopId, activityId })}
                onNext={openNext}
                onOutbound={openOutbound}
                onInbound={openInbound}
              />
            )}
            {tab === 'gastos' && <Expenses trip={trip} places={places} home={home} onOpen={openExpense} onAdd={() => setModal({ kind: 'expense' })} />}
          </>
        ) : stop && place ? (
          <>
            <header className="stop-head">
              <div>
                <p className="eyebrow blue">
                  Parada {idx + 1} de {trip.stops.length} · {place.country}
                </p>
                <div className="title-row">
                  <h1 className="big-title">{place.name}</h1>
                  <div className="stop-tools">
                    <button className="icon-btn ghost" title="Mover para cima" disabled={idx === 0} onClick={() => moveStop(trip.id, idx, -1)}>
                      <ChevronUp size={17} />
                    </button>
                    <button
                      className="icon-btn ghost"
                      title="Mover para baixo"
                      disabled={idx === trip.stops.length - 1}
                      onClick={() => moveStop(trip.id, idx, 1)}
                    >
                      <ChevronDown size={17} />
                    </button>
                    <button className="icon-btn ghost" title="Editar parada" onClick={() => setModal({ kind: 'stop', stopId: stop.id })}>
                      <Pencil size={16} />
                    </button>
                  </div>
                </div>
                <p className="muted">
                  {rangeDash(stop.startDate, stop.endDate)} · {plural(nights(stop), 'noite', 'noites')} ·{' '}
                  <span title={currencyName(stopCurrency(stop, places))}>
                    {currencyName(stopCurrency(stop, places))} ({currencySymbol(stopCurrency(stop, places))})
                  </span>
                </p>
              </div>
              <div className="tabs">
                {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
                  <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                    {TAB_LABEL[t]}
                  </button>
                ))}
              </div>
            </header>

            {tab === 'dias' && (
              <>
                <div className="card lodging-card">
                  <span className="lodging-icon">
                    <BedDouble size={20} />
                  </span>
                  <div className="grow">
                    <small className="muted">Hospedagem</small>
                    <strong>{stop.lodging?.name ?? 'Ainda não definida'}</strong>
                  </div>
                  <button className="btn" onClick={() => setModal({ kind: 'lodging', stopId: stop.id })}>
                    {stop.lodging ? 'Ver reserva' : 'Adicionar'}
                  </button>
                </div>
                <div className="days">
                  {dateRange(stop.startDate, stop.endDate).map((date, di) => (
                    <DayCard
                      key={date}
                      n={di + 1}
                      date={date}
                      items={dayItems(trip, idx, date, places, home, openersFor(idx))}
                      onAdd={() => setModal({ kind: 'activity', stopId: stop.id, date })}
                      onMap={() => setModal({ kind: 'daymap', date })}
                    />
                  ))}
                </div>
              </>
            )}

            {tab === 'mapa' && <RouteMap className="big-map card" points={points} showLabels onPick={selectStop} />}

            {tab === 'reservas' && (
              <Reservations
                trip={trip}
                places={places}
                home={home}
                onLodging={(id) => setModal({ kind: 'lodging', stopId: id })}
                onActivity={(stopId, activityId) => setModal({ kind: 'activity', stopId, activityId })}
                onNext={openNext}
                onOutbound={openOutbound}
                onInbound={openInbound}
              />
            )}

            {tab === 'gastos' && <Expenses trip={trip} places={places} home={home} stopId={stop.id} onOpen={openExpense} onAdd={() => setModal({ kind: 'expense', stopId: stop.id })} />}
          </>
        ) : (
          <div className="empty-page">
            <h2>Comece pela primeira parada</h2>
            <p className="muted">Adicione as cidades da viagem na ordem em que vai passar por elas.</p>
            <button className="btn primary" onClick={() => setModal({ kind: 'stop' })}>
              <Plus size={16} /> Adicionar parada
            </button>
          </div>
        )}
      </section>

      {/* ── Lateral direita ── */}
      <aside className="panel right">
        <p className="section-label">Rota</p>
        <RouteMap className="mini-map" points={points} onPick={selectStop} />
        <Checklist trip={trip} />
        <Budget trip={trip} places={places} onEdit={() => setModal({ kind: 'estimates' })} />
      </aside>

      {modal?.kind === 'trip' && <TripForm tripId={trip.id} onClose={() => setModal(null)} />}
      {modal?.kind === 'stop' && (
        <StopForm tripId={trip.id} stopId={modal.stopId} onClose={() => setModal(null)} onSaved={selectStop} />
      )}
      {modal?.kind === 'activity' && (
        <ActivityForm
          tripId={trip.id}
          stopId={modal.stopId}
          activityId={modal.activityId}
          date={modal.date}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === 'lodging' && <LodgingForm tripId={trip.id} stopId={modal.stopId} onClose={() => setModal(null)} />}
      {modal?.kind === 'transport' && (
        <TransportForm
          tripId={trip.id}
          target={modal.target}
          title={modal.title}
          defaultDate={modal.defaultDate}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === 'expense' && (
        <ExpenseForm tripId={trip.id} expenseId={modal.expenseId} stopId={modal.stopId} onClose={() => setModal(null)} />
      )}
      {modal?.kind === 'estimates' && <EstimatesForm tripId={trip.id} onClose={() => setModal(null)} />}
      {modal?.kind === 'daymap' && (
        <DayMap
          trip={trip}
          date={modal.date}
          stopIdxs={trip.stops.map((st, i) => ({ st, i })).filter(({ st }) => modal.date >= st.startDate && modal.date <= st.endDate).map(({ i }) => i)}
          places={places}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

function moveStop(tripId: string, i: number, dir: -1 | 1) {
  useStore.getState().update((d) => {
    const t = d.trips.find((x) => x.id === tripId)!;
    const j = i + dir;
    if (j < 0 || j >= t.stops.length) return;
    [t.stops[i], t.stops[j]] = [t.stops[j], t.stops[i]];
  });
}

function TripDates({ trip }: { trip: Trip }) {
  const r = tripRange(trip);
  return (
    <p className="muted trip-dates">
      {rangeArrow(r.start, r.end)} · {plural(tripNights(trip), 'noite', 'noites')}
    </p>
  );
}

function TravelersLine({ trip, places, onEdit }: { trip: Trip; places: Map<string, Place>; onEdit(): void }) {
  if (trip.travelers.length === 0)
    return (
      <button className="link-btn" onClick={onEdit}>
        + Viajantes
      </button>
    );
  const joins = trip.travelers
    .filter((t) => t.joinsAtStopId && trip.stops.some((s) => s.id === t.joinsAtStopId))
    .map((t) => `${t.name} entra em ${places.get(trip.stops.find((s) => s.id === t.joinsAtStopId)!.placeId)?.name}`);
  return (
    <div className="travelers-line" onClick={onEdit}>
      <Avatars people={trip.travelers} />
      <span className="muted">{[plural(trip.travelers.length, 'viajante', 'viajantes'), ...joins].join(' · ')}</span>
    </div>
  );
}

function TransportChip({ t, label, onClick }: { t?: Transport; label: string; onClick(): void }) {
  const Icon = t?.mode ? MODE_ICON[t.mode] : null;
  return (
    <div className="transport-link">
      <span className="rail" />
      <button className={'transport-chip' + (Icon ? ' set' : '')} onClick={onClick} title={label}>
        {Icon ? (
          <>
            <Icon size={14} /> {TRANSPORT_LABEL[t!.mode!]}
            {t!.date && <> · {dayMonth(t!.date)}</>}
            {t!.time && <> · {t!.time}</>}
            {t!.arrivalTime && <> → {t!.arrivalTime}</>}
          </>
        ) : (
          <>+ {label}</>
        )}
      </button>
    </div>
  );
}

/* ── Dias ── */

interface DayItem {
  key: string;
  kind: 'chegada' | 'hospedagem' | 'transporte' | 'passeio' | 'comida' | 'compras' | 'deslocamento' | 'outro';
  image?: Attachment;
  /** ingressos/comprovantes da atividade */
  files?: Attachment[];
  label: string;
  title: string;
  onClick(): void;
  /** chave de ordenação (horário); itens sem horário vão para o fim */
  sort: string;
  /** duração em minutos (deixa a caixa mais alta) */
  minutes?: number;
  /** horário em que termina (para detectar sobreposição) */
  end?: string;
  /** título da atividade anterior com que este item se sobrepõe */
  overlaps?: string;
}

function dayItems(
  trip: Trip,
  idx: number,
  date: string,
  places: Map<string, Place>,
  home: Place | undefined,
  open: { lodging(): void; next(): void; prev(): void; outbound(): void; inbound(): void; activity(id: string): void },
): DayItem[] {
  const stop = trip.stops[idx];
  const prev = trip.stops[idx - 1];
  const next = trip.stops[idx + 1];
  const pname = (s?: Stop) => (s ? places.get(s.placeId)?.name ?? '' : '');
  const name = pname(stop);
  const inStop = (d?: string): d is string => !!d && d >= stop.startDate && d <= stop.endDate;
  const items: DayItem[] = [];

  // Chegada: pelo transporte que vem da parada anterior (ou pela ida de casa)
  const arrT = idx === 0 ? trip.outbound : prev?.transportToNext;
  const arrDate = inStop(arrT?.arrivalDate) ? arrT!.arrivalDate! : stop.startDate;
  const arrSort = arrT?.arrivalTime ?? '00:00';
  if (date === arrDate) {
    const who = idx === 0 ? travelersAt(trip, 0).map((t) => t.name) : [];
    const from = idx === 0 ? home?.name : pname(prev);
    items.push({
      key: 'arr',
      kind: 'chegada',
      label: ['Chegada', arrT?.arrivalTime].filter(Boolean).join(' · '),
      title: [
        `Chegada a ${name}`,
        who.length ? joinListLabel(who) : '',
        arrT?.mode ? `${TRANSPORT_LABEL[arrT.mode]}${from ? ` vindo de ${from}` : ''}` : from ? `vindo de ${from}` : '',
        arrT?.ref ?? '',
      ]
        .filter(Boolean)
        .join(' · '),
      onClick: idx === 0 ? open.outbound : open.prev,
      sort: arrSort,
    });
    const joining = trip.travelers.filter((t) => t.joinsAtStopId === stop.id && idx > 0);
    if (joining.length)
      items.push({
        key: 'join',
        kind: 'chegada',
        label: 'Encontro',
        title: `${joinListLabel(joining.map((t) => t.name))} entra na viagem`,
        onClick: () => {},
        sort: arrSort + '~1',
      });
    // hospedagem não vira item automático na agenda (o hotel continua automático no mapa do dia)
  }

  for (const a of stop.activities.filter((x) => x.date === date)) {
    const minutes = durationMin(a.time, a.endTime);
    const when = a.time && a.endTime ? `${a.time}–${a.endTime}` : a.time;
    items.push({
      key: a.id,
      kind: a.kind,
      minutes,
      end: minutes !== undefined && a.endTime! > a.time! ? a.endTime : undefined,
      label: [
        ACTIVITY_KIND_LABEL[a.kind],
        a.localMode && LOCAL_MODE_LABEL[a.localMode],
        when,
        minutes !== undefined && fmtDuration(minutes),
      ]
        .filter(Boolean)
        .join(' · '),
      image: a.image,
      files: a.attachments,
      title:
        a.title +
        (a.cost === 0 ? ' · Grátis' : a.cost ? ` · ${fmtMoney(a.cost, costCurrency(a, stopCurrency(stop, places)))}` : ''),
      onClick: () => open.activity(a.id),
      sort: a.time ?? '98',
    });
  }

  // Saída: transporte para a próxima parada (ou volta para casa)
  const depT = next ? stop.transportToNext : inboundView(trip);
  const depDate = inStop(depT?.date) ? depT!.date! : stop.endDate;
  if (date === depDate && (next || home))
    items.push({
      key: 'dep',
      kind: 'transporte',
      label: [next ? 'Transporte' : 'Volta', depT?.time].filter(Boolean).join(' · '),
      title: `${name} → ${next ? pname(next) : home!.name} · ${transportSummary(depT)}`,
      onClick: next ? open.next : open.inbound,
      sort: depT?.time ?? '99',
    });

  const sorted = items.map((it, i) => ({ it, i })).sort((a, b) => a.it.sort.localeCompare(b.it.sort) || a.i - b.i).map((x) => x.it);
  // marca atividades que começam antes de a anterior (com fim) terminar
  let busy: { end: string; title: string } | null = null;
  for (const it of sorted) {
    const start = /^\d\d:\d\d/.test(it.sort) ? it.sort.slice(0, 5) : null;
    if (start && busy && start < busy.end) it.overlaps = busy.title;
    if (it.end && (!busy || it.end > busy.end)) busy = { end: it.end, title: it.title };
  }
  return sorted;
}

/** Altura da caixa: ~30 px por hora a mais, até 10 h (para não ocupar a tela toda) */
const itemHeight = (minutes: number) => 58 + (Math.min(minutes, 600) / 60) * 30;

function DayCard({
  n,
  date,
  items,
  onAdd,
  cities,
  adds,
  onMap,
}: {
  n: number;
  date: string;
  items: DayItem[];
  onAdd?(): void;
  /** cidades do dia (visão geral); em dia de troca, duas */
  cities?: { id: string; name: string; color: string; onClick?(): void }[];
  /** um botão de atividade por cidade (visão geral) */
  adds?: { label: string; onClick(): void }[];
  /** abre o mapa do dia */
  onMap?(): void;
}) {
  return (
    <div className="card day" style={cities?.[0] ? { borderTopColor: cities[0].color } : undefined}>
      <header>
        <button className="day-title" onClick={onMap} disabled={!onMap} title="Ver o roteiro do dia no mapa">
          <h3>
            Dia {n} · {dayMonth(date)}
          </h3>
          {onMap && <MapIcon size={15} className="day-map-icon" />}
        </button>
        <span className="muted">{weekday(date)}</span>
      </header>
      {cities && (
        <div className="day-cities">
          {cities.map((c, i) => (
            <span key={c.id} className="city-tag" style={{ ['--city' as string]: c.color }}>
              {i > 0 && <span className="muted">→ </span>}
              {c.onClick ? (
                <button className="city-link" title={`Abrir só ${c.name}`} onClick={c.onClick}>
                  {c.name}
                </button>
              ) : (
                c.name
              )}
            </span>
          ))}
        </div>
      )}
      <div className="day-items">
        {items.map((it) => (
          <button
            key={it.key}
            className={'day-item ' + it.kind + (it.image ? ' with-image' : '') + (it.minutes ? ' timed' : '')}
            style={it.minutes ? { minHeight: itemHeight(it.minutes) } : undefined}
            onClick={it.onClick}
          >
            <small>
              {it.label}
              {it.overlaps && (
                <em className="overlap" title={`Começa antes de “${it.overlaps}” terminar`}>
                  · sobrepõe
                </em>
              )}
            </small>
            <span>
              {it.title}
              {it.files?.length ? (
                <span
                  className="day-attach"
                  role="button"
                  title={it.files.length === 1 ? `Abrir ${it.files[0].name}` : `${it.files.length} anexos: abra a atividade para ver`}
                  onClick={(e) => {
                    if (it.files!.length !== 1) return;
                    e.stopPropagation();
                    openAttachment(it.files![0]).then((err) => err && alert(`Não foi possível abrir: ${err}`));
                  }}
                >
                  <Paperclip size={13} />
                  {it.files.length > 1 && <small>{it.files.length}</small>}
                </span>
              ) : null}
            </span>
            {it.image && (
              <img
                className="day-thumb"
                src={imageUrl(it.image)}
                alt=""
                title="Abrir imagem"
                onClick={(e) => {
                  e.stopPropagation();
                  openAttachment(it.image!);
                }}
              />
            )}
          </button>
        ))}
      </div>
      {adds ? (
        <div className="add-row">
          {adds.map((a) => (
            <button key={a.label} className="add-activity" onClick={a.onClick}>
              + {a.label}
            </button>
          ))}
        </div>
      ) : (
        <button className="add-activity" onClick={onAdd}>
          + Atividade
        </button>
      )}
    </div>
  );
}

/** Cores das cidades na visão geral (pela ordem das paradas) */
const CITY_COLORS = ['#5aa9ff', '#f5a524', '#a78bfa', '#3ec28f', '#f472b6', '#2dd4bf', '#f87171', '#facc15'];

/** Todos os dias da viagem lado a lado; dias de troca juntam as duas cidades */
function OverviewDays({
  trip,
  places,
  home,
  openersFor,
  onAdd,
  onCity,
  onMap,
}: {
  trip: Trip;
  places: Map<string, Place>;
  home?: Place;
  openersFor(i: number): Parameters<typeof dayItems>[5];
  onAdd(stopId: string, date: string): void;
  onCity(stopId: string): void;
  onMap(date: string): void;
}) {
  const r = tripRange(trip);
  const dates = dateRange(r.start, r.end);
  const name = (st: Stop) => places.get(st.placeId)?.name ?? '?';
  return (
    <>
      <p className="muted small timeline-hint">
        Role para o lado para ver todos os dias (ou use Shift + rodinha do mouse). Clique no nome da cidade num dia para abrir só ela.
      </p>
      <div className="timeline">
        {dates.map((date, di) => {
          const here = trip.stops.map((st, i) => ({ st, i })).filter(({ st }) => date >= st.startDate && date <= st.endDate);
          const items = here
            .flatMap(({ i, st }) =>
              dayItems(trip, i, date, places, home, openersFor(i)).map((it) => ({ ...it, key: st.id + ':' + it.key })),
            )
            .map((it, k) => ({ it, k }))
            .sort((a, b) => a.it.sort.localeCompare(b.it.sort) || a.k - b.k)
            .map((x) => x.it);
          return (
            <div key={date} className="timeline-col">
              <DayCard
                n={di + 1}
                date={date}
                items={items}
                onMap={here.length ? () => onMap(date) : undefined}
                cities={here.map(({ st, i }) => ({
                  id: st.id,
                  name: name(st),
                  color: CITY_COLORS[i % CITY_COLORS.length],
                  onClick: () => onCity(st.id),
                }))}
                adds={
                  here.length > 1
                    ? here.map(({ st }) => ({ label: name(st), onClick: () => onAdd(st.id, date) }))
                    : here.length === 1
                      ? [{ label: 'Atividade', onClick: () => onAdd(here[0].st.id, date) }]
                      : []
                }
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ── Reservas ── */

function Reservations({
  trip,
  places,
  home,
  onLodging,
  onActivity,
  onNext,
  onOutbound,
  onInbound,
}: {
  trip: Trip;
  places: Map<string, Place>;
  home?: Place;
  onLodging(id: string): void;
  onActivity(stopId: string, activityId: string): void;
  onNext(s: Stop, i: number): void;
  onOutbound(): void;
  onInbound(): void;
}) {
  const name = (s: Stop) => places.get(s.placeId)?.name ?? '?';
  const rows: { key: string; icon: ReactNode; title: string; when: string; ref?: string; cost?: string; files?: Attachment[]; ok: boolean; onClick(): void }[] = [];
  const tIcon = (t?: Transport) => {
    const I = t?.mode ? MODE_ICON[t.mode] : MoveRight;
    return <I size={17} />;
  };
  const first = trip.stops[0];
  const last = trip.stops[trip.stops.length - 1];
  const money = (x: { cost?: number; currency?: string } | undefined, fallback: string) =>
    x?.cost === 0 ? 'Grátis' : x?.cost ? fmtMoney(x.cost, costCurrency(x, fallback)) : undefined;

  if (home && first)
    rows.push({
      key: 'out',
      icon: tIcon(trip.outbound),
      title: `${trip.roundTrip ? 'Ida (passagem de ida e volta)' : 'Ida'} · ${home.name} → ${name(first)} · ${transportSummary(trip.outbound)}`,
      when: dayMonth(trip.outbound?.date ?? first.startDate),
      ref: trip.outbound?.ref,
      cost: money(trip.outbound, HOME_CURRENCY),
      files: trip.outbound?.attachments,
      ok: !!trip.outbound?.mode,
      onClick: onOutbound,
    });
  trip.stops.forEach((s, i) => {
    rows.push({
      key: 'l' + s.id,
      icon: <BedDouble size={17} />,
      title: `${name(s)} · ${s.lodging?.name ?? 'hospedagem a definir'}`,
      when: rangeDash(s.startDate, s.endDate),
      ref: s.lodging?.ref,
      cost: money(s.lodging, stopCurrency(s, places)),
      files: s.lodging?.attachments,
      ok: !!s.lodging?.name,
      onClick: () => onLodging(s.id),
    });
    // atividades com ingresso/comprovante anexado
    s.activities
      .filter((a) => a.attachments?.length)
      .sort((a, b) => (a.date + (a.time ?? '99')).localeCompare(b.date + (b.time ?? '99')))
      .forEach((a) =>
        rows.push({
          key: 'a' + a.id,
          icon: <Ticket size={17} />,
          title: `${name(s)} · ${a.title}`,
          when: dayMonth(a.date) + (a.time ? ` · ${a.time}` : ''),
          cost: money(a, stopCurrency(s, places)),
          files: a.attachments,
          ok: true,
          onClick: () => onActivity(s.id, a.id),
        }),
      );
    const next = trip.stops[i + 1];
    if (next)
      rows.push({
        key: 't' + s.id,
        icon: tIcon(s.transportToNext),
        title: `${name(s)} → ${name(next)} · ${transportSummary(s.transportToNext)}`,
        when: dayMonth(s.transportToNext?.date ?? s.endDate),
        ref: s.transportToNext?.ref,
        cost: money(s.transportToNext, stopCurrency(s, places)),
        files: s.transportToNext?.attachments,
        ok: !!s.transportToNext?.mode,
        onClick: () => onNext(s, i),
      });
  });
  if (home && last)
    rows.push({
      key: 'in',
      icon: tIcon(trip.inbound),
      title: `Volta · ${name(last)} → ${home.name} · ${transportSummary(inboundView(trip))}`,
      when: dayMonth(trip.inbound?.date ?? last.endDate),
      ref: inboundView(trip)?.ref,
      cost: trip.roundTrip ? 'incluído na ida' : money(trip.inbound, HOME_CURRENCY),
      files: inboundView(trip)?.attachments,
      ok: !!trip.inbound?.mode,
      onClick: onInbound,
    });

  return (
    <div className="card reservations">
      <p className="res-head muted small">Todas as reservas da viagem, em ordem</p>
      {rows.map((r) => (
        <button key={r.key} className="res-row" onClick={r.onClick}>
          <span className={'res-icon' + (r.ok ? ' ok' : '')}>{r.icon}</span>
          <span className="grow">
            <strong>{r.title}</strong>
            <small className="muted">
              {r.when}
              {r.ref && <> · {r.ref}</>}
            </small>
          </span>
          {r.files?.length ? (
            <span
              className="res-attach"
              role="button"
              title={r.files.length === 1 ? `Abrir ${r.files[0].name}` : `${r.files.length} comprovantes: abra a reserva para ver`}
              onClick={(e) => {
                if (r.files!.length !== 1) return; // vários: deixa abrir a reserva
                e.stopPropagation();
                openAttachment(r.files![0]).then((err) => err && alert(`Não foi possível abrir: ${err}`));
              }}
            >
              <Paperclip size={15} />
              {r.files.length > 1 && <small>{r.files.length}</small>}
            </span>
          ) : (
            <span className="res-attach empty" />
          )}
          <span className="res-cost">{r.cost ?? '—'}</span>
          <span className={'badge ' + (r.ok ? 'ok' : 'todo')}>{r.ok ? 'Definido' : 'A definir'}</span>
        </button>
      ))}
    </div>
  );
}

/* ── Gastos ── */

/** Texto com os links (http/https) clicáveis; abrem no navegador padrão */
function Linkified({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <small className={className}>
      {parts.map((p, i) =>
        i % 2 ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" title={p} onClick={(e) => e.stopPropagation()}>
            {linkLabel(p)}
          </a>
        ) : (
          p
        ),
      )}
    </small>
  );
}

/** "https://www.tickets.com/abc/def" → "tickets.com ↗" */
const linkLabel = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '') + ' ↗';
  } catch {
    return url;
  }
};

/** Valor com as casas decimais da moeda: € 145,00 */
const fmtExact = (amount: number, code: string) => {
  try {
    return amount.toLocaleString('pt-BR', { style: 'currency', currency: code });
  } catch {
    return `${code} ${amount.toLocaleString('pt-BR')}`;
  }
};

/** Grupos recolhidos da tabela de gastos, guardados por viagem (sobrevivem à troca de aba e ao reinício) */
function useCollapsedGroups(tripId: string): [Set<string>, (s: Set<string>) => void] {
  const key = 'gastos-recolhidos:' + tripId;
  const [state, setState] = useState(() => {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem(key) ?? '[]'));
    } catch {
      return new Set<string>();
    }
  });
  const set = (s: Set<string>) => {
    setState(s);
    try {
      localStorage.setItem(key, JSON.stringify([...s]));
    } catch {
      /* sem localStorage: fica só na sessão */
    }
  };
  return [state, set];
}

function Expenses({
  trip,
  places,
  home,
  stopId,
  onOpen,
  onAdd,
}: {
  trip: Trip;
  places: Map<string, Place>;
  home?: Place;
  /** só os gastos desta parada */
  stopId?: string;
  onOpen(o: ExpenseOpen): void;
  onAdd(): void;
}) {
  const update = useStore((s) => s.update);
  const all = expenseRows(trip, places, home);
  const rows = stopId ? all.filter((r) => r.stopId === stopId) : all;
  const currencies = expenseCurrencies(trip, places, rows);
  const foreign = currencies.filter((c) => c !== HOME_CURRENCY);
  const totals = new Map<string, number>(currencies.map((c) => [c, 0]));
  for (const r of rows) if (r.amount) totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.amount);
  const pending = rows.filter((r) => r.amount === undefined).length;
  const rates = trip.rates ?? {};
  /** valor em reais pela cotação informada; undefined = sem cotação */
  const toBRL = (amount: number, c: string) => (c === HOME_CURRENCY ? amount : rates[c] ? amount * rates[c] : undefined);
  const hasRates = foreign.some((c) => rates[c]);
  const missingRate = foreign.filter((c) => totals.get(c) && !rates[c]);
  const grandTotal = currencies.reduce((sum, c) => sum + (toBRL(totals.get(c) ?? 0, c) ?? 0), 0);
  const setRate = (c: string, v: number | undefined) =>
    update((d) => {
      const t = d.trips.find((x) => x.id === trip.id)!;
      t.rates ??= {};
      if (v && v > 0) t.rates[c] = v;
      else delete t.rates[c];
    });
  // gastos não confirmados (valor chutado, ainda não comprado)
  const unconfSet = new Set(trip.unconfirmed ?? []);
  const isUnc = (r: (typeof rows)[number]) => r.amount !== undefined && unconfSet.has(r.key);
  const toggleUnc = (key: string) =>
    update((d) => {
      const t = d.trips.find((x) => x.id === trip.id)!;
      const set = new Set(t.unconfirmed ?? []);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      t.unconfirmed = [...set];
    });
  const uncTotals = new Map<string, number>();
  for (const r of rows) if (isUnc(r) && r.amount) uncTotals.set(r.currency, (uncTotals.get(r.currency) ?? 0) + r.amount);
  const uncCount = rows.filter(isUnc).length;
  const uncBRL = [...uncTotals].reduce((sum, [c, v]) => sum + (toBRL(v, c) ?? 0), 0);
  /** botão de confirmar/desconfirmar o valor de uma linha */
  const confButton = (r: (typeof rows)[number]) =>
    r.amount !== undefined && (
      <button
        className={'exp-conf' + (isUnc(r) ? ' unc' : '')}
        title={isUnc(r) ? 'Valor não confirmado (chute). Toque para marcar como confirmado' : 'Valor confirmado. Toque para marcar como não confirmado'}
        onClick={(e) => {
          e.stopPropagation();
          toggleUnc(r.key);
        }}
      >
        {isUnc(r) ? <CircleDashed size={16} /> : <CircleCheck size={16} />}
      </button>
    );
  // grupos recolhidos ("cat:passeios", "city:<stopId>"), lembrados por viagem
  const [collapsed, setCollapsed] = useCollapsedGroups(trip.id);
  // celular: só duas colunas (descrição | valor), senão a descrição some à direita
  const phone = usePhone();
  const catKey = (c: BudgetCategory) => 'cat:' + c;
  const cityKey = (sid?: string) => 'city:' + (sid ?? '');
  /** quantidade e soma por moeda de cada grupo, para mostrar quando recolhido */
  const groups = new Map<string, { count: number; sums: Map<string, number> }>();
  const addTo = (k: string, r: (typeof rows)[number]) => {
    const g = groups.get(k) ?? { count: 0, sums: new Map<string, number>() };
    g.count++;
    if (r.amount) g.sums.set(r.currency, (g.sums.get(r.currency) ?? 0) + r.amount);
    groups.set(k, g);
  };
  for (const r of rows) {
    addTo(catKey(r.category), r);
    if (r.category === 'passeios' && !stopId) addTo(cityKey(r.stopId), r);
  }
  const groupKeys = [...groups.keys()];
  const allCollapsed = groupKeys.length > 0 && groupKeys.every((k) => collapsed.has(k));
  const toggle = (k: string) => {
    const next = new Set(collapsed);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setCollapsed(next);
  };
  const groupSummary = (k: string) => {
    const g = groups.get(k);
    if (!g) return null;
    const money = [...g.sums].map(([c, v]) => fmtExact(v, c));
    // em reais pela cotação: só quando há moeda estrangeira e todas elas têm cotação
    const hasForeign = [...g.sums.keys()].some((c) => c !== HOME_CURRENCY);
    const converted = [...g.sums].map(([c, v]) => toBRL(v, c));
    const brl = hasForeign && converted.every((v) => v !== undefined) ? converted.reduce((a, v) => a! + v!, 0)! : undefined;
    return (
      <span className="exp-group-sum">
        {plural(g.count, 'item', 'itens')}
        {money.length > 0 && ' · ' + money.join(' + ')}
        {brl !== undefined && <span className="exp-group-brl">≈ {fmtExact(brl, HOME_CURRENCY)}</span>}
      </span>
    );
  };
  const chevron = (open: boolean) =>
    open ? <ChevronDown size={14} className="exp-chev" /> : <ChevronRight size={14} className="exp-chev" />;
  let lastCat: BudgetCategory | undefined;
  let lastCity: string | undefined;
  const cols = phone ? 2 : currencies.length + (hasRates ? 2 : 1);
  const cityName = (sid?: string) => {
    const st = sid ? trip.stops.find((x) => x.id === sid) : undefined;
    return st ? places.get(st.placeId)?.name ?? '?' : 'Viagem toda';
  };

  return (
    <div className="card expenses">
      <div className="exp-summary">
        {currencies.map((c) => {
          const total = totals.get(c) ?? 0;
          const brl = c === HOME_CURRENCY ? undefined : toBRL(total, c);
          return (
            <div key={c} className="exp-total">
              <small className="muted">Gasto em {currencyName(c)}</small>
              <strong className={total ? '' : 'zero'}>{fmtExact(total, c)}</strong>
              {!!uncTotals.get(c) && <small className="exp-unc-line">inclui {fmtExact(uncTotals.get(c)!, c)} não confirmado</small>}
              {c !== HOME_CURRENCY && (
                <>
                  <label className="exp-rate" title={`Cotação média que você pagou: quantos reais por 1 ${currencySymbol(c)}`}>
                    <span>1 {currencySymbol(c)} =</span>
                    <span className="muted">R$</span>
                    <NumberInput key={c} value={rates[c]} min={0} placeholder="cotação" onChange={(v) => setRate(c, v)} />
                  </label>
                  <small className="exp-conv">{brl !== undefined && total ? `≈ ${fmtExact(brl, HOME_CURRENCY)}` : '\u00a0'}</small>
                </>
              )}
            </div>
          );
        })}
        {foreign.length > 0 && (
          <div className="exp-total grand">
            <small>Total em reais</small>
            <strong>{fmtExact(grandTotal, HOME_CURRENCY)}</strong>
            {uncBRL > 0 && <small className="exp-unc-line">inclui ≈ {fmtExact(uncBRL, HOME_CURRENCY)} não confirmado</small>}
            <small className="muted">
              {missingRate.length
                ? `Sem cotação: ${missingRate.map(currencySymbol).join(', ')} (não entra na soma)`
                : 'Reais + as outras moedas convertidas pela cotação'}
            </small>
          </div>
        )}
      </div>

      <div className="exp-actions">
        <button className="btn primary" onClick={onAdd}>
          <Plus size={15} /> Adicionar gasto
        </button>
        {groupKeys.length > 1 && (
          <button className="btn" onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groupKeys))}>
            {allCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            {allCollapsed ? 'Expandir tudo' : 'Recolher tudo'}
          </button>
        )}
        {foreign.length > 0 && !hasRates && (
          <span className="field-hint">Preencha a cotação média que você pagou em cada moeda para ver tudo em reais.</span>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="muted exp-empty">Nenhum gasto lançado ainda.</p>
      ) : (
        <div className="exp-scroll">
          <table className="exp-table">
            <thead>
              {phone ? (
                <tr>
                  <th>Despesa</th>
                  <th className="num">Valor</th>
                </tr>
              ) : (
              <tr>
                {currencies.map((c) => (
                  <th key={c} className="num" title={currencyName(c)}>
                    {c === HOME_CURRENCY ? 'Reais' : currencyName(c)}
                  </th>
                ))}
                {hasRates && <th className="num">≈ Em reais</th>}
                <th>Descrição da despesa</th>
              </tr>
              )}
            </thead>
            <tbody>
              {rows.map((r) => {
                const head = r.category !== lastCat;
                lastCat = r.category;
                // passeios: divisória por cidade (não na aba de uma parada só)
                const byCity = r.category === 'passeios' && !stopId;
                const city = byCity ? r.stopId ?? '' : undefined;
                const cityHead = byCity && (head || city !== lastCity);
                lastCity = city;
                const conv = r.amount ? toBRL(r.amount, r.currency) : undefined;
                const cK = catKey(r.category);
                const catOpen = !collapsed.has(cK);
                const ciK = cityKey(r.stopId);
                const cityOpen = !byCity || !collapsed.has(ciK);
                return [
                  head && (
                    <tr key={'h' + r.category} className="exp-cat" onClick={() => toggle(cK)} title={catOpen ? 'Recolher' : 'Expandir'}>
                      <td colSpan={cols}>
                        {chevron(catOpen)}
                        {BUDGET_LABEL[r.category]}
                        {!catOpen && groupSummary(cK)}
                      </td>
                    </tr>
                  ),
                  cityHead && catOpen && (
                    <tr key={'c' + r.key} className="exp-city" onClick={() => toggle(ciK)} title={cityOpen ? 'Recolher' : 'Expandir'}>
                      <td colSpan={cols}>
                        {chevron(cityOpen)}
                        {cityName(r.stopId)}
                        {!cityOpen && groupSummary(ciK)}
                      </td>
                    </tr>
                  ),
                  catOpen && cityOpen && phone && (
                    <tr key={r.key} className={'exp-row' + (isUnc(r) ? ' unc' : '')} onClick={() => onOpen(r.open)}>
                      <td className={r.amount === undefined ? 'exp-desc pending' : 'exp-desc'}>
                        {confButton(r)}
                        {byCity || stopId ? r.title ?? r.label : r.label}
                        {r.amount === undefined && <span className="badge todo">sem valor</span>}
                      {isUnc(r) && <span className="badge unc">não confirmado</span>}
                        {r.open.kind === 'expense' && <span className="badge neutral">avulso</span>}
                        {r.notes?.trim() && <Linkified className="exp-notes" text={r.notes.trim()} />}
                      </td>
                      <td className="num">
                        {r.amount === undefined ? (
                          <span className="exp-dash">–</span>
                        ) : r.amount === 0 ? (
                          <span className="exp-free">Grátis</span>
                        ) : (
                          <span className="exp-val">{fmtExact(r.amount, r.currency)}</span>
                        )}
                        {r.currency !== HOME_CURRENCY && conv !== undefined && <small className="exp-conv exp-conv-line">≈ {fmtExact(conv, HOME_CURRENCY)}</small>}
                      </td>
                    </tr>
                  ),
                  catOpen && cityOpen && !phone && <tr key={r.key} className={'exp-row' + (isUnc(r) ? ' unc' : '')} onClick={() => onOpen(r.open)} title="Abrir para editar">
                    {currencies.map((c) => (
                      <td key={c} className="num">
                        {c !== r.currency || r.amount === undefined ? (
                          <span className="exp-dash">–</span>
                        ) : r.amount === 0 ? (
                          <span className="exp-free">Grátis</span>
                        ) : (
                          <span className="exp-val">{fmtExact(r.amount, c)}</span>
                        )}
                      </td>
                    ))}
                    {hasRates && (
                      <td className="num exp-conv">{conv !== undefined ? fmtExact(conv, HOME_CURRENCY) : <span className="exp-dash">–</span>}</td>
                    )}
                    <td className={r.amount === undefined ? 'exp-desc pending' : 'exp-desc'}>
                      {confButton(r)}
                      {byCity || stopId ? r.title ?? r.label : r.label}
                      {r.amount === undefined && <span className="badge todo">sem valor</span>}
                      {isUnc(r) && <span className="badge unc">não confirmado</span>}
                      {r.open.kind === 'expense' && <span className="badge neutral">avulso</span>}
                      {r.notes?.trim() && <Linkified className="exp-notes" text={r.notes.trim()} />}
                    </td>
                  </tr>,
                ];
              })}
            </tbody>
            <tfoot>
              {phone ? (
                <tr>
                  <td>Total</td>
                  <td className="num">
                    {currencies.filter((c) => totals.get(c)).map((c) => (
                      <span key={c} className="exp-foot-line">{fmtExact(totals.get(c)!, c)}</span>
                    ))}
                    {foreign.length > 0 && hasRates && <span className="exp-foot-line exp-val">≈ {fmtExact(grandTotal, HOME_CURRENCY)}</span>}
                  </td>
                </tr>
              ) : (
              <tr>
                {currencies.map((c) => (
                  <td key={c} className="num">
                    {totals.get(c) ? fmtExact(totals.get(c)!, c) : <span className="exp-dash">–</span>}
                  </td>
                ))}
                {hasRates && <td className="num">{fmtExact(grandTotal, HOME_CURRENCY)}</td>}
                <td>Total</td>
              </tr>
              )}
            </tfoot>
          </table>
        </div>
      )}
      {rows.length > 0 && (
        <p className="field-hint exp-hint exp-legend">
          <CircleCheck size={13} /> confirmado · <CircleDashed size={13} /> não confirmado (chute).{' '}
          {uncCount > 0 ? plural(uncCount, 'valor ainda não confirmado', 'valores ainda não confirmados') + '. ' : ''}Toque no círculo para trocar.
        </p>
      )}
      {pending > 0 && (
        <p className="field-hint exp-hint">
          {plural(pending, 'item ainda sem valor', 'itens ainda sem valor')}. Clique numa linha para lançar o valor.
        </p>
      )}
    </div>
  );
}

/* ── Checklist ── */

function Checklist({ trip }: { trip: Trip }) {
  const update = useStore((s) => s.update);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const done = trip.checklist.filter((c) => c.done).length;
  const edit = (fn: (t: Trip) => void) =>
    update((d) => {
      fn(d.trips.find((t) => t.id === trip.id)! as Trip);
    });

  const add = () => {
    const v = text.trim();
    if (v) edit((t) => void t.checklist.push({ id: uid(), text: v, done: false }));
    setText('');
  };

  return (
    <div className="checklist">
      <div className="section-row">
        <p className="section-label">Antes de ir</p>
        <span className="muted small">
          {done}/{trip.checklist.length}
        </span>
      </div>
      <ul>
        {trip.checklist.map((c) => (
          <li key={c.id} className={c.done ? 'done' : ''}>
            <label className="check">
              <input
                type="checkbox"
                checked={c.done}
                onChange={() =>
                  edit((t) => {
                    const it = t.checklist.find((x) => x.id === c.id)!;
                    it.done = !it.done;
                  })
                }
              />
              <span>{c.text}</span>
            </label>
            <button
              className="icon-btn ghost tiny"
              title="Remover item"
              onClick={() => edit((t) => void (t.checklist = t.checklist.filter((x) => x.id !== c.id)))}
            >
              <X size={14} />
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <input
          autoFocus
          className="inline-input"
          placeholder="Novo item e Enter"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
            if (e.key === 'Escape') setAdding(false);
          }}
          onBlur={() => {
            add();
            setAdding(false);
          }}
        />
      ) : (
        <button className="link-btn" onClick={() => setAdding(true)}>
          + Item
        </button>
      )}
    </div>
  );
}

/* ── Orçamento ── */

function Budget({ trip, places, onEdit }: { trip: Trip; places: Map<string, Place>; onEdit(): void }) {
  const { sums, total } = budget(trip, places);
  const [byCity, setByCity] = useState(false);
  const perCity = budgetByCity(trip, places);
  const cats: BudgetCategory[] = ['transporte', 'hospedagem', 'passeios', 'comida'];
  if (sums.outros.size) cats.push('outros');
  const currencies = [...total.keys()];
  return (
    <div className="card budget">
      <div className="section-row">
        <p className="section-label">Orçamento</p>
        {currencies.length === 0 && <strong className="budget-total">—</strong>}
      </div>
      {currencies.length > 0 && (
        <div className="budget-totals">
          {fmtBag(total)
            .split(' + ')
            .map((line) => (
              <strong key={line} className="budget-total">
                {line}
              </strong>
            ))}
          {currencies.length > 1 && <span className="muted small">Totais separados por moeda, sem conversão</span>}
        </div>
      )}
      {trip.stops.length > 0 && (
        <div className="segmented budget-mode">
          <button className={!byCity ? 'on' : ''} onClick={() => setByCity(false)}>
            Por categoria
          </button>
          <button className={byCity ? 'on' : ''} onClick={() => setByCity(true)}>
            Por cidade
          </button>
        </div>
      )}
      {!byCity &&
        cats.map((c) => (
          <div key={c} className="budget-row">
            <span className="muted">{BUDGET_LABEL[c]}</span>
            <span>{sums[c].size ? fmtBag(sums[c]) : '—'}</span>
          </div>
        ))}
      {byCity && (
        <>
          {perCity.cities.map((c) => (
            <div key={c.placeId} className="budget-city">
              <div className="budget-row">
                <span>{c.name}</span>
                <span>{c.total.size ? fmtBag(c.total) : '—'}</span>
              </div>
              {c.total.size > 0 && (
                <small className="muted">
                  {(Object.keys(BUDGET_LABEL) as BudgetCategory[])
                    .filter((k) => c.sums[k]?.size)
                    .map((k) => `${BUDGET_LABEL[k]} ${fmtBag(c.sums[k]!)}`)
                    .join(' · ')}
                </small>
              )}
            </div>
          ))}
          {perCity.between.size > 0 && (
            <div className="budget-row">
              <span className="muted">Transporte entre cidades</span>
              <span>{fmtBag(perCity.between)}</span>
            </div>
          )}
          {perCity.loose.size > 0 && (
            <div className="budget-row">
              <span className="muted">Outros gastos</span>
              <span>{fmtBag(perCity.loose)}</span>
            </div>
          )}
          {perCity.extras.size > 0 && (
            <div className="budget-row">
              <span className="muted">Estimativas extras</span>
              <span>{fmtBag(perCity.extras)}</span>
            </div>
          )}
          <p className="field-hint">
            Cada cidade soma a hospedagem e as atividades de lá. Passagens entre cidades (e ida/volta) ficam à parte.
          </p>
        </>
      )}
      {trip.travelers.length > 1 && currencies.length > 0 && (
        <div className="budget-row per-person">
          <span className="muted">Por pessoa</span>
          <span>{fmtBag(total, trip.travelers.length)}</span>
        </div>
      )}
      <button className="link-btn" onClick={onEdit}>
        Editar estimativas
      </button>
    </div>
  );
}
