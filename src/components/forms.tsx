import { useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import type { Draft } from 'immer';
import { useStore } from '../store';
import type { Activity, ActivityKind, AppData, BudgetCategory, Lodging, Place, Transport, TransportMode, Traveler, Trip, LocalMode } from '../types';
import { BUDGET_LABEL, STATUS_LABEL, TRANSPORT_LABEL, TRAVELER_COLORS, findDuplicatePlace, findNearbyPlace, nights, placeMap, stopCurrency, uid } from '../model';
import { addDays, dateRange, dayMonth, diffDays, durationMin, fmtDuration, isValidISO, todayISO, weekday } from '../utils/dates';
import { AttachmentList, CitySearch, ImagePicker, CurrencySelect, Field, Modal, MoneyInput, NumberInput, type CityPick } from './ui';
import { HOME_CURRENCY, currencyForCountry } from '../utils/currency';
import { regionAt, stateAt } from '../utils/states';

const findTrip = (d: Draft<AppData>, id: string) => d.trips.find((t) => t.id === id);

function Footer({ onDelete, deleteLabel, onCancel, onSave, saveLabel = 'Salvar', canSave = true }: {
  onDelete?(): void;
  deleteLabel?: string;
  onCancel(): void;
  onSave(): void;
  saveLabel?: string;
  canSave?: boolean;
}) {
  return (
    <>
      {onDelete ? (
        <button className="btn danger-ghost" onClick={onDelete}>
          <Trash2 size={15} /> {deleteLabel ?? 'Excluir'}
        </button>
      ) : (
        <span />
      )}
      <div className="row gap">
        <button className="btn" onClick={onCancel}>
          Cancelar
        </button>
        <button className="btn primary" onClick={onSave} disabled={!canSave}>
          {saveLabel}
        </button>
      </div>
    </>
  );
}

/* ───────────────────────── Lugar ───────────────────────── */

export function PlaceForm({
  placeId,
  initial,
  onClose,
  onSaved,
}: {
  placeId?: string;
  initial?: Partial<Place>;
  onClose(): void;
  onSaved?(id: string): void;
}) {
  const { data, update } = useStore();
  const existing = data.places.find((p) => p.id === placeId);
  const [p, setP] = useState<Place>(
    existing ?? {
      id: uid(),
      name: '',
      country: '',
      lat: 0,
      lon: 0,
      status: 'visited',
      highlights: [],
      notes: '',
      ...initial,
      region: initial?.region ?? (initial?.lat !== undefined && initial?.lon !== undefined ? regionAt(initial.lon, initial.lat)?.name ?? '' : ''),
    },
  );
  const [hl, setHl] = useState(p.highlights.join(', '));
  const set = (patch: Partial<Place>) => setP((x) => ({ ...x, ...patch }));
  // estado e país acompanham as coordenadas, até o usuário digitar neles
  const [touched, setTouched] = useState({ region: false, country: false });
  // muda só quando uma cidade é escolhida na busca, para recarregar os campos numéricos
  const [pickNonce, setPickNonce] = useState(0);
  const setCoord = (patch: { lat?: number; lon?: number }) =>
    setP((x) => {
      const next = { ...x, ...patch };
      const st = stateAt(next.lon, next.lat);
      return {
        ...next,
        ...(touched.region ? {} : { region: st?.name ?? '' }),
        ...(touched.country || !st ? {} : { country: st.country }),
      };
    });
  const valid = p.name.trim() && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  // não deixa cadastrar a mesma cidade duas vezes (em roteiros a cidade pode repetir, no atlas não)
  const dup = p.name.trim() ? findDuplicatePlace(data.places, p, p.id) : undefined;
  const near = !dup && p.name.trim() ? findNearbyPlace(data.places, p, p.id) : undefined;

  const save = () => {
    const final: Place = {
      ...p,
      name: p.name.trim(),
      country: p.country.trim(),
      region: p.region?.trim() || regionAt(p.lon, p.lat)?.name || '',
      highlights: hl.split(',').map((s) => s.trim()).filter(Boolean),
    };
    update((d) => {
      if (final.status === 'home') for (const o of d.places) if (o.status === 'home' && o.id !== final.id) o.status = 'visited';
      const i = d.places.findIndex((x) => x.id === final.id);
      if (i >= 0) d.places[i] = final;
      else d.places.push(final);
    });
    onSaved?.(final.id);
    onClose();
  };

  const remove = () => {
    const uses = data.trips.flatMap((t) => t.stops.filter((s) => s.placeId === p.id).map(() => t.name));
    if (uses.length) {
      alert(`Este lugar está em ${uses.length} parada(s) (${[...new Set(uses)].join(', ')}). Remova-o das viagens primeiro.`);
      return;
    }
    if (!confirm(`Excluir “${p.name}” do atlas?`)) return;
    update((d) => {
      d.places = d.places.filter((x) => x.id !== p.id);
    });
    useStore.getState().selectPlace(null);
    onClose();
  };

  return (
    <Modal
      title={existing ? `Editar ${existing.name}` : 'Marcar lugar'}
      onClose={onClose}
      footer={<Footer onDelete={existing ? remove : undefined} onCancel={onClose} onSave={save} canSave={!!valid && !dup} />}
    >
      {!existing && (
        <Field label="Buscar cidade" hint="Preenche nome, país e coordenadas. Dá pra ajustar tudo abaixo.">
          <CitySearch
            places={[]}
            autoFocus
            onPick={(c: CityPick) =>             {
              set({ name: c.name, country: c.country, lat: c.lat, lon: c.lon, region: c.region || regionAt(c.lon, c.lat)?.name || '' });
              setTouched({ region: false, country: false });
              setPickNonce((n) => n + 1);
            }}
          />
        </Field>
      )}
      <div className="grid-2">
        <Field label="Nome">
          <input value={p.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Estado / região">
          <input value={p.region ?? ''} placeholder="Automático pelas coordenadas" onChange={(e) => {
              set({ region: e.target.value });
              setTouched((t) => ({ ...t, region: true }));
            }}
          />
        </Field>
        <Field label="País">
          <input
            value={p.country}
            onChange={(e) => {
              set({ country: e.target.value });
              setTouched((t) => ({ ...t, country: true }));
            }}
          />
        </Field>
        <span />
        <Field label="Latitude">
          <NumberInput key={'lat' + pickNonce} value={round(p.lat)} onChange={(v) => setCoord({ lat: v ?? 0 })} />
        </Field>
        <Field label="Longitude">
          <NumberInput key={'lon' + pickNonce} value={round(p.lon)} onChange={(v) => setCoord({ lon: v ?? 0 })} />
        </Field>
      </div>
      {dup && (
        <div className="warning">
          <AlertTriangle size={15} />
          <span className="grow">
            <strong>{dup.name}</strong> já está no seu atlas ({[dup.region, dup.country].filter(Boolean).join(', ')} ·{' '}
            {STATUS_LABEL[dup.status].toLowerCase()}).
          </span>
          <button
            className="link-btn"
            onClick={() => {
              onClose();
              useStore.getState().selectPlace(dup.id);
              useStore.getState().setView({ name: 'atlas' });
            }}
          >
            Ver o existente
          </button>
        </div>
      )}
      {near && (
        <div className="warning soft">
          <AlertTriangle size={15} />
          <span className="grow">
            Fica a {near.km < 0.1 ? 'menos de 100 m' : `${near.km.toFixed(1).replace('.', ',')} km`} de{' '}
            <strong>{near.place.name}</strong>, que já está no atlas. Se for o mesmo lugar, não precisa cadastrar de novo.
          </span>
        </div>
      )}
      <Field label="Situação">
        <div className="segmented">
          {(['visited', 'planned', 'home'] as const).map((s) => (
            <button key={s} className={p.status === s ? 'on' : ''} onClick={() => set({ status: s })}>
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Destaques" hint="Separe por vírgulas. Ex.: Rijksmuseum, Casa de Anne Frank">
        <input value={hl} onChange={(e) => setHl(e.target.value)} />
      </Field>
      <Field label="Notas">
        <textarea rows={4} value={p.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </Modal>
  );
}

const round = (n: number) => Math.round(n * 10000) / 10000;

/* ───────────────────────── Viagem ───────────────────────── */

export function TripForm({ tripId, onClose, onSaved }: { tripId?: string; onClose(): void; onSaved?(id: string): void }) {
  const { data, update } = useStore();
  const existing = data.trips.find((t) => t.id === tripId);
  const today = todayISO();
  const [t, setT] = useState<Trip>(
    existing ?? {
      id: uid(),
      name: '',
      startDate: addDays(today, 30),
      endDate: addDays(today, 37),
      travelers: [{ id: uid(), name: 'Eu', color: TRAVELER_COLORS[0] }],
      stops: [],
      checklist: [],
      estimates: {},
      notes: '',
    },
  );
  const set = (patch: Partial<Trip>) => setT((x) => ({ ...x, ...patch }));
  const setTraveler = (id: string, patch: Partial<Traveler>) =>
    set({ travelers: t.travelers.map((tr) => (tr.id === id ? { ...tr, ...patch } : tr)) });
  const places = placeMap(data);
  const hasStops = t.stops.length > 0;
  const valid = t.name.trim() && (hasStops || (isValidISO(t.startDate) && isValidISO(t.endDate) && t.endDate >= t.startDate));

  const save = () => {
    const final = { ...t, name: t.name.trim(), travelers: t.travelers.filter((tr) => tr.name.trim()) };
    update((d) => {
      const i = d.trips.findIndex((x) => x.id === final.id);
      if (i >= 0) {
        // mantém as paradas atuais (podem ter mudado em outro lugar)
        d.trips[i] = { ...final, stops: d.trips[i].stops } as Trip;
      } else d.trips.push(final);
    });
    onSaved?.(final.id);
    onClose();
  };

  const remove = () => {
    if (!confirm(`Excluir a viagem “${t.name}”? Isso não pode ser desfeito.`)) return;
    update((d) => {
      d.trips = d.trips.filter((x) => x.id !== t.id);
    });
    useStore.getState().setView({ name: 'trips' });
    onClose();
  };

  return (
    <Modal
      title={existing ? 'Editar viagem' : 'Nova viagem'}
      onClose={onClose}
      width={560}
      footer={
        <Footer
          onDelete={existing ? remove : undefined}
          deleteLabel="Excluir viagem"
          onCancel={onClose}
          onSave={save}
          saveLabel={existing ? 'Salvar' : 'Criar viagem'}
          canSave={!!valid}
        />
      }
    >
      <Field label="Nome da viagem">
        <input autoFocus value={t.name} placeholder="Ex.: Europa 2027" onChange={(e) => set({ name: e.target.value })} />
      </Field>
      {hasStops ? (
        <p className="muted small">As datas da viagem vêm das paradas. Edite as paradas para mudar as datas.</p>
      ) : (
        <div className="grid-2">
          <Field label="Início">
            <input type="date" value={t.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          </Field>
          <Field label="Fim">
            <input type="date" value={t.endDate} onChange={(e) => set({ endDate: e.target.value })} />
          </Field>
        </div>
      )}

      <div className="field">
        <span className="field-label">Viajantes</span>
        <div className="travelers-edit">
          {t.travelers.map((tr) => (
            <div key={tr.id} className="traveler-row">
              <button
                className="avatar"
                style={{ background: tr.color }}
                title="Trocar cor"
                onClick={() => {
                  const i = TRAVELER_COLORS.indexOf(tr.color);
                  setTraveler(tr.id, { color: TRAVELER_COLORS[(i + 1) % TRAVELER_COLORS.length] });
                }}
              >
                {tr.name.trim().charAt(0).toUpperCase() || '?'}
              </button>
              <input value={tr.name} placeholder="Nome" onChange={(e) => setTraveler(tr.id, { name: e.target.value })} />
              {t.stops.length > 1 ? (
                <select
                  value={tr.joinsAtStopId ?? ''}
                  onChange={(e) => setTraveler(tr.id, { joinsAtStopId: e.target.value || undefined })}
                >
                  <option value="">Desde o início</option>
                  {t.stops.slice(1).map((s) => (
                    <option key={s.id} value={s.id}>
                      Entra em {places.get(s.placeId)?.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="muted small join-fixed">Desde o início</span>
              )}
              <button
                className="icon-btn ghost"
                title="Remover"
                onClick={() => set({ travelers: t.travelers.filter((x) => x.id !== tr.id) })}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          {t.stops.length < 2 && (
            <span className="field-hint">
              Para escolher em que cidade alguém entra na viagem, adicione as paradas primeiro e depois edite a viagem
              (no lápis ao lado do nome).
            </span>
          )}
          <button
            className="link-btn"
            onClick={() =>
              set({
                travelers: [
                  ...t.travelers,
                  { id: uid(), name: '', color: TRAVELER_COLORS[t.travelers.length % TRAVELER_COLORS.length] },
                ],
              })
            }
          >
            + Viajante
          </button>
        </div>
      </div>

      <Field label="Notas">
        <textarea rows={3} value={t.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </Modal>
  );
}

/* ───────────────────────── Parada ───────────────────────── */

export function StopForm({
  tripId,
  stopId,
  onClose,
  onSaved,
}: {
  tripId: string;
  stopId?: string;
  onClose(): void;
  onSaved?(id: string): void;
}) {
  const { data, update } = useStore();
  const trip = data.trips.find((t) => t.id === tripId)!;
  const existing = trip.stops.find((s) => s.id === stopId);
  const last = trip.stops[trip.stops.length - 1];
  const currentPlace = existing ? data.places.find((p) => p.id === existing.placeId) : undefined;

  const [city, setCity] = useState<CityPick | null>(
    currentPlace
      ? { name: currentPlace.name, country: currentPlace.country, lat: currentPlace.lat, lon: currentPlace.lon, placeId: currentPlace.id }
      : null,
  );
  const [start, setStart] = useState(existing?.startDate ?? last?.endDate ?? trip.startDate);
  const [n, setN] = useState<number | undefined>(existing ? nights(existing) : 2);
  const [shift, setShift] = useState(true);
  // moeda local: a da parada, ou deduzida pelo país da cidade escolhida
  const guessCurrency = (c: CityPick | null) => (c && currencyForCountry(stateAt(c.lon, c.lat)?.iso)) || HOME_CURRENCY;
  const [currency, setCurrency] = useState<string | null>(existing?.currency ?? null);
  const effCurrency = currency ?? guessCurrency(city);
  const idx = existing ? trip.stops.findIndex((s) => s.id === existing.id) : trip.stops.length;
  const hasFollowing = idx < trip.stops.length - 1;
  const valid = !!city && isValidISO(start) && n !== undefined && n >= 0;
  const sameAs = city && !city.placeId ? findDuplicatePlace(data.places, city) : undefined;
  const cityHint = !city || city.placeId
    ? undefined
    : sameAs
      ? `${sameAs.name} já está no seu atlas: a parada vai usar esse lugar.`
      : `Novo lugar: ${city.name}, ${city.country}. Entra no atlas como planejado.`;

  const save = () => {
    if (!city || n === undefined) return;
    const end = addDays(start, n);
    const id = existing?.id ?? uid();
    update((d) => {
      // reaproveita a cidade se ela já estiver no atlas (evita duplicar)
      let placeId = city.placeId ?? findDuplicatePlace(d.places as Place[], city)?.id;
      if (!placeId) {
        placeId = uid();
        d.places.push({
          id: placeId,
          name: city.name,
          country: city.country,
          region: city.region || regionAt(city.lon, city.lat)?.name || '',
          lat: city.lat,
          lon: city.lon,
          status: 'planned',
          highlights: [],
          notes: '',
        });
      }
      const t = findTrip(d, tripId)!;
      if (existing) {
        const s = t.stops.find((x) => x.id === id)!;
        const delta = diffDays(s.endDate, end);
        s.placeId = placeId;
        s.startDate = start;
        s.endDate = end;
        s.currency = effCurrency;
        // datas de atividades acompanham a parada se o início mudou
        const startDelta = diffDays(existing.startDate, start);
        if (startDelta) for (const a of s.activities) a.date = addDays(a.date, startDelta);
        if (shift && delta) {
          for (const o of t.stops.slice(idx + 1)) {
            o.startDate = addDays(o.startDate, delta);
            o.endDate = addDays(o.endDate, delta);
            for (const a of o.activities) a.date = addDays(a.date, delta);
          }
        }
      } else {
        t.stops.push({ id, placeId, startDate: start, endDate: end, currency: effCurrency, activities: [] });
      }
    });
    onSaved?.(id);
    onClose();
  };

  const remove = () => {
    if (!existing || !confirm(`Remover a parada ${currentPlace?.name ?? ''} desta viagem?`)) return;
    update((d) => {
      const t = findTrip(d, tripId)!;
      t.stops = t.stops.filter((s) => s.id !== existing.id);
      for (const tr of t.travelers) if (tr.joinsAtStopId === existing.id) tr.joinsAtStopId = undefined;
    });
    useStore.getState().setView({ name: 'trip', tripId });
    onClose();
  };

  return (
    <Modal
      title={existing ? `Editar parada · ${currentPlace?.name ?? ''}` : 'Adicionar parada'}
      onClose={onClose}
      footer={
        <Footer
          onDelete={existing ? remove : undefined}
          deleteLabel="Remover parada"
          onCancel={onClose}
          onSave={save}
          saveLabel={existing ? 'Salvar' : 'Adicionar'}
          canSave={valid}
        />
      }
    >
      <Field label="Cidade" hint={cityHint}>
        <CitySearch places={data.places} autoFocus={!existing} initial={city?.name} onPick={setCity} />
      </Field>
      <div className="grid-2">
        <Field label="Chegada">
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Noites" hint={valid ? `Saída em ${dayMonth(addDays(start, n!))} (${weekday(addDays(start, n!))})` : undefined}>
          <NumberInput value={n} step="1" min={0} onChange={(v) => setN(v === undefined ? undefined : Math.round(v))} />
        </Field>
      </div>
      <Field label="Moeda local" hint="Padrão dos custos desta parada: hospedagem, passeios e o transporte que sai daqui.">
        <CurrencySelect value={effCurrency} onChange={setCurrency} long />
      </Field>
      {existing && hasFollowing && (
        <label className="check">
          <input type="checkbox" checked={shift} onChange={(e) => setShift(e.target.checked)} />
          <span>Ajustar as datas das paradas seguintes</span>
        </label>
      )}
    </Modal>
  );
}

/* ───────────────────────── Atividade ───────────────────────── */

export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = {
  passeio: 'Passeio',
  comida: 'Comida',
  hospedagem: 'Hospedagem',
  compras: 'Compras',
  deslocamento: 'Deslocamento',
  outro: 'Outro',
};

export const LOCAL_MODE_LABEL: Record<LocalMode, string> = {
  metro: 'Metrô',
  onibus: 'Ônibus',
  trem: 'Trem',
  uber: 'Uber / táxi',
  pe: 'A pé',
  bicicleta: 'Bicicleta',
  barco: 'Barco',
  outro: 'Outro',
};

export function ActivityForm({
  tripId,
  stopId,
  activityId,
  date,
  onClose,
}: {
  tripId: string;
  stopId: string;
  activityId?: string;
  date?: string;
  onClose(): void;
}) {
  const { data, update } = useStore();
  const stop = data.trips.find((t) => t.id === tripId)!.stops.find((s) => s.id === stopId)!;
  const existing = stop.activities.find((a) => a.id === activityId);
  const [a, setA] = useState<Activity>(existing ?? { id: uid(), date: date ?? stop.startDate, kind: 'passeio', title: '' });
  const set = (patch: Partial<Activity>) => setA((x) => ({ ...x, ...patch }));
  const days = dateRange(stop.startDate, stop.endDate);
  const local = stopCurrency(stop, placeMap(data));
  const cityName = data.places.find((p) => p.id === stop.placeId)?.name ?? '';
  const dur = durationMin(a.time, a.endTime);

  const save = () => {
    const final = {
      ...a,
      title: a.title.trim(),
      time: a.time || undefined,
      endTime: a.time && a.endTime ? a.endTime : undefined,
      notes: a.notes?.trim() || undefined,
      localMode: a.kind === 'deslocamento' ? a.localMode : undefined,
      // nome mudou: o local antigo pode estar errado, então será procurado de novo
      // (a não ser que tenha sido corrigido à mão no mapa)
      place: existing && existing.title.trim() !== a.title.trim() && !a.place?.manual ? undefined : a.place,
    };
    update((d) => {
      const s = findTrip(d, tripId)!.stops.find((x) => x.id === stopId)!;
      const i = s.activities.findIndex((x) => x.id === final.id);
      if (i >= 0) s.activities[i] = final;
      else s.activities.push(final);
    });
    onClose();
  };

  const remove = () => {
    update((d) => {
      const s = findTrip(d, tripId)!.stops.find((x) => x.id === stopId)!;
      s.activities = s.activities.filter((x) => x.id !== a.id);
    });
    onClose();
  };

  return (
    <Modal
      title={existing ? 'Editar atividade' : 'Nova atividade'}
      onClose={onClose}
      footer={<Footer onDelete={existing ? remove : undefined} onCancel={onClose} onSave={save} canSave={!!a.title.trim()} />}
    >
      <Field label="O quê">
        <input
          autoFocus
          value={a.title}
          placeholder={a.kind === 'deslocamento'
              ? 'Ex.: Heathrow → King’s Cross'
              : a.kind === 'hospedagem'
                ? 'Ex.: Check-in no Hotel Lisboa'
                : 'Ex.: Museu Britânico'}
          onChange={(e) => set({ title: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && a.title.trim() && save()}
        />
      </Field>
      <Field label="Tipo">
        <div className="segmented">
          {(Object.keys(ACTIVITY_KIND_LABEL) as ActivityKind[]).map((k) => (
            <button key={k} className={a.kind === k ? 'on' : ''} onClick={() => set({ kind: k })}>
              {ACTIVITY_KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </Field>
      {a.kind === 'deslocamento' && (
        <Field label="Como">
          <div className="segmented wrap">
            {(Object.keys(LOCAL_MODE_LABEL) as LocalMode[]).map((m) => (
              <button key={m} className={a.localMode === m ? 'on' : ''} onClick={() => set({ localMode: a.localMode === m ? undefined : m })}>
                {LOCAL_MODE_LABEL[m]}
              </button>
            ))}
          </div>
        </Field>
      )}
      <div className="grid-3">
        <Field label="Dia">
          <select value={a.date} onChange={(e) => set({ date: e.target.value })}>
            {days.map((d, i) => (
              <option key={d} value={d}>
                Dia {i + 1} · {dayMonth(d)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Início">
          <input type="time" value={a.time ?? ''} onChange={(e) => set({ time: e.target.value })} />
        </Field>
        <Field label="Fim">
          <input
            type="time"
            value={a.endTime ?? ''}
            disabled={!a.time}
            title={a.time ? undefined : 'Preencha o início primeiro'}
            onChange={(e) => set({ endTime: e.target.value || undefined })}
          />
        </Field>
      </div>
      {dur !== undefined && (
        <p className="field-hint duration-hint">
          Duração: {fmtDuration(dur)}
          {a.endTime! <= a.time! && ' (termina no dia seguinte)'}
        </p>
      )}
      <Field label="Custo" hint="Coloque 0 para marcar como grátis; deixe vazio se ainda não sabe.">
        <MoneyInput amount={a.cost} currency={a.currency || local} onChange={(cost, currency) => set({ cost, currency })} />
      </Field>
      <AttachmentList
        label="Ingressos / comprovantes"
        items={a.attachments ?? []}
        onChange={(attachments) => set({ attachments: attachments.length ? attachments : undefined })}
      />
      <ImagePicker
        image={a.image}
        onChange={(image) => set({ image })}
        query={a.title.trim() ? `${a.title.trim()} ${cityName}` : ''}
        fallback={a.title}
        autoSuggest={a.kind === 'passeio' && !existing?.image}
      />
      <Field label="Notas">
        <textarea rows={3} value={a.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </Modal>
  );
}

/* ───────────────────────── Hospedagem ───────────────────────── */

export function LodgingForm({ tripId, stopId, onClose }: { tripId: string; stopId: string; onClose(): void }) {
  const { data, update } = useStore();
  const stop = data.trips.find((t) => t.id === tripId)!.stops.find((s) => s.id === stopId)!;
  const place = data.places.find((p) => p.id === stop.placeId);
  const [l, setL] = useState<Lodging>(stop.lodging ?? { name: '' });
  const local = stopCurrency(stop, placeMap(data));
  const set = (patch: Partial<Lodging>) => setL((x) => ({ ...x, ...patch }));

  const write = (val: Lodging | undefined) => {
    update((d) => {
      const s = findTrip(d, tripId)!.stops.find((x) => x.id === stopId)!;
      s.lodging = val;
    });
    onClose();
  };

  return (
    <Modal
      title={`Hospedagem em ${place?.name ?? ''}`}
      onClose={onClose}
      footer={
        <Footer
          onDelete={stop.lodging ? () => write(undefined) : undefined}
          deleteLabel="Remover"
          onCancel={onClose}
          onSave={() =>
            write({
              ...l,
              name: l.name.trim(),
              place:
                stop.lodging && (stop.lodging.name !== l.name.trim() || (stop.lodging.address ?? '') !== (l.address ?? ''))
                  ? undefined
                  : l.place,
            })
          }
          canSave={!!l.name.trim()}
        />
      }
    >
      <Field label="Nome">
        <input autoFocus value={l.name} placeholder="Hotel, hostel, Airbnb…" onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="Endereço">
        <input value={l.address ?? ''} onChange={(e) => set({ address: e.target.value })} />
      </Field>
      <Field label="Código da reserva">
        <input value={l.ref ?? ''} onChange={(e) => set({ ref: e.target.value })} />
      </Field>
      <Field label={`Custo total · ${nights(stop)} noites`}>
        <MoneyInput amount={l.cost} currency={l.currency || local} onChange={(cost, currency) => set({ cost, currency })} />
      </Field>
      <AttachmentList items={l.attachments ?? []} onChange={(attachments) => set({ attachments })} />
      <Field label="Notas">
        <textarea rows={3} value={l.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </Modal>
  );
}

/* ───────────────────────── Transporte ───────────────────────── */

export type TransportTarget = { kind: 'next'; stopId: string } | { kind: 'outbound' } | { kind: 'inbound' };

type Ticket = Pick<Transport, 'cost' | 'currency' | 'ref' | 'attachments'>;
const ticketOf = (t?: Transport): Ticket => ({ cost: t?.cost, currency: t?.currency, ref: t?.ref, attachments: t?.attachments });
const hasTicket = (t?: Transport) => !!(t?.cost || t?.ref || t?.attachments?.length);

export function TransportForm({
  tripId,
  target,
  title,
  defaultDate,
  onClose,
}: {
  tripId: string;
  target: TransportTarget;
  title: string;
  defaultDate?: string;
  onClose(): void;
}) {
  const { data, update } = useStore();
  const trip = data.trips.find((t) => t.id === tripId)!;
  const isEnd = target.kind !== 'next'; // ida ou volta de casa
  const current =
    target.kind === 'next'
      ? trip.stops.find((s) => s.id === target.stopId)?.transportToNext
      : target.kind === 'outbound'
        ? trip.outbound
        : trip.inbound;
  const [tr, setTr] = useState<Transport>(
    current ?? { date: defaultDate, mode: target.kind === 'inbound' && trip.roundTrip ? trip.outbound?.mode : undefined },
  );
  // ida e volta numa passagem só: valor/código/comprovantes ficam na ida
  const [rt, setRt] = useState(isEnd && !!trip.roundTrip);
  const [ticket, setTicket] = useState<Ticket>(rt ? ticketOf(trip.outbound) : ticketOf(current));
  const setT = (patch: Partial<Ticket>) => setTicket((x) => ({ ...x, ...patch }));
  // ao juntar a partir da volta, o valor já lançado na ida prevalece
  const discarded = rt && target.kind === 'inbound' && !trip.roundTrip && hasTicket(trip.outbound) && current?.cost;

  const toggleRoundTrip = (on: boolean) => {
    setRt(on);
    if (target.kind === 'inbound') {
      if (on && hasTicket(trip.outbound)) setTicket(ticketOf(trip.outbound));
      if (!on) setTicket(trip.roundTrip ? {} : ticketOf(current));
    }
  };

  const fromStop = target.kind === 'next' ? trip.stops.find((s) => s.id === target.stopId) : undefined;
  const local = fromStop ? stopCurrency(fromStop, placeMap(data)) : HOME_CURRENCY;
  // nomes de origem e destino, para os títulos das seções
  const pl = placeMap(data);
  const homeName = data.places.find((p) => p.status === 'home')?.name;
  const stopName = (i: number) => pl.get(trip.stops[i]?.placeId ?? '')?.name;
  const fromIdx = fromStop ? trip.stops.indexOf(fromStop) : -1;
  const fromName =
    target.kind === 'next' ? stopName(fromIdx) : target.kind === 'outbound' ? homeName : stopName(trip.stops.length - 1);
  const toName =
    target.kind === 'next' ? stopName(fromIdx + 1) : target.kind === 'outbound' ? stopName(0) : homeName;
  const dep = `${tr.date ?? ''} ${tr.time ?? ''}`;
  const arr = `${tr.arrivalDate ?? tr.date ?? ''} ${tr.arrivalTime ?? ''}`;
  const arrivalBefore = !!(tr.date && tr.time && tr.arrivalTime) && arr < dep;
  const set = (patch: Partial<Transport>) => setTr((x) => ({ ...x, ...patch }));

  const save = () => {
    const own: Transport = {
      ...tr,
      cost: undefined,
      currency: undefined,
      ref: undefined,
      attachments: undefined,
      arrivalDate: tr.arrivalDate ?? (tr.arrivalTime ? tr.date : undefined),
      notes: tr.notes?.trim() || undefined,
    };
    const tk: Ticket = { ...ticket, ref: ticket.ref?.trim() || undefined };
    update((d) => {
      const t = findTrip(d, tripId)!;
      if (target.kind === 'next') {
        t.stops.find((s) => s.id === target.stopId)!.transportToNext = { ...own, ...tk };
      } else if (rt) {
        t.roundTrip = true;
        if (target.kind === 'outbound') t.outbound = { ...own, ...tk };
        else {
          t.inbound = own;
          t.outbound = { ...(t.outbound ?? {}), ...tk };
        }
      } else {
        t.roundTrip = false;
        if (target.kind === 'outbound') t.outbound = { ...own, ...tk };
        else t.inbound = { ...own, ...tk };
      }
    });
    onClose();
  };

  const clear = () => {
    update((d) => {
      const t = findTrip(d, tripId)!;
      if (target.kind === 'next') t.stops.find((s) => s.id === target.stopId)!.transportToNext = undefined;
      else {
        t.roundTrip = false;
        if (target.kind === 'outbound') t.outbound = undefined;
        else t.inbound = undefined;
      }
    });
    onClose();
  };

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={<Footer onDelete={current ? clear : undefined} deleteLabel="Limpar" onCancel={onClose} onSave={save} />}
    >
      <Field label="Meio de transporte">
        <div className="segmented wrap">
          {(Object.keys(TRANSPORT_LABEL) as TransportMode[]).map((m) => (
            <button key={m} className={tr.mode === m ? 'on' : ''} onClick={() => set({ mode: tr.mode === m ? undefined : m })}>
              {TRANSPORT_LABEL[m]}
            </button>
          ))}
        </div>
      </Field>
      <p className="form-section">Saída{fromName ? ` de ${fromName}` : ''}</p>
      <div className="grid-2">
        <Field label="Data">
          <input
            type="date"
            value={tr.date ?? ''}
            onChange={(e) => {
              const date = e.target.value || undefined;
              // chegada acompanha a saída enquanto não for preenchida à parte
              set({ date, ...(tr.arrivalDate === tr.date || !tr.arrivalDate ? { arrivalDate: date } : {}) });
            }}
          />
        </Field>
        <Field label="Horário">
          <input type="time" value={tr.time ?? ''} onChange={(e) => set({ time: e.target.value || undefined })} />
        </Field>
      </div>
      <p className="form-section">Chegada{toName ? ` em ${toName}` : ''}</p>
      <div className="grid-2">
        <Field label="Data">
          <input
            type="date"
            value={tr.arrivalDate ?? tr.date ?? ''}
            onChange={(e) => set({ arrivalDate: e.target.value || undefined })}
          />
        </Field>
        <Field label="Horário" hint="Aparece na agenda do destino.">
          <input type="time" value={tr.arrivalTime ?? ''} onChange={(e) => set({ arrivalTime: e.target.value || undefined })} />
        </Field>
      </div>
      {arrivalBefore && (
        <p className="field-hint">
          A chegada está antes da saída. Se for por causa de fuso horário, tudo bem; senão, confira as datas.
        </p>
      )}

      <p className="form-section">Passagem</p>
      {isEnd && (
        <div className={'roundtrip' + (rt ? ' on' : '')}>
          <label className="check">
            <input type="checkbox" checked={rt} onChange={(e) => toggleRoundTrip(e.target.checked)} />
            <span>Ida e volta compradas juntas (uma passagem só)</span>
          </label>
          {rt && (
            <span className="field-hint">
              O valor, o código e os comprovantes abaixo valem para a ida e para a volta, e o valor entra uma vez só no
              orçamento.
            </span>
          )}
          {discarded && (
            <span className="field-hint error-text">
              A volta tinha um valor próprio; ao salvar, fica valendo o valor da passagem de ida e volta abaixo.
            </span>
          )}
        </div>
      )}
      <Field label={rt ? 'Valor da passagem (ida e volta)' : 'Custo'}>
        <MoneyInput amount={ticket.cost} currency={ticket.currency || local} onChange={(cost, currency) => setT({ cost, currency })} />
      </Field>
      <Field label="Código da reserva / voo">
        <input value={ticket.ref ?? ''} placeholder="Ex.: LA8084 · ABC123" onChange={(e) => setT({ ref: e.target.value })} />
      </Field>
      <AttachmentList items={ticket.attachments ?? []} onChange={(attachments) => setT({ attachments })} />
      <Field label="Notas">
        <textarea rows={3} value={tr.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
    </Modal>
  );
}

/* ───────────────────────── Orçamento ───────────────────────── */

export function EstimatesForm({ tripId, onClose }: { tripId: string; onClose(): void }) {
  const { data, update } = useStore();
  const trip = data.trips.find((t) => t.id === tripId)!;
  const [est, setEst] = useState(trip.estimates);

  return (
    <Modal
      title="Estimativas de orçamento"
      onClose={onClose}
      footer={
        <Footer
          onCancel={onClose}
          onSave={() => {
            update((d) => {
              findTrip(d, tripId)!.estimates = est;
            });
            onClose();
          }}
        />
      }
    >
      <p className="muted small">
        Valores extras somados aos custos lançados em hospedagens, transportes e atividades. Use para gastos ainda sem
        detalhe, como comida por dia. Cada valor pode estar numa moeda; os totais ficam separados por moeda.
      </p>
      <div className="grid-2">
        {(Object.keys(BUDGET_LABEL) as BudgetCategory[]).map((k) => (
          <Field key={k} label={BUDGET_LABEL[k]}>
            <MoneyInput
              amount={est[k]?.amount}
              currency={est[k]?.currency ?? HOME_CURRENCY}
              onChange={(amount, currency) =>
                setEst((e) => ({ ...e, [k]: amount === undefined ? undefined : { amount, currency } }))
              }
            />
          </Field>
        ))}
      </div>
    </Modal>
  );
}

/* ───────────────────────── Gasto avulso ───────────────────────── */

export function ExpenseForm({
  tripId,
  expenseId,
  stopId,
  onClose,
}: {
  tripId: string;
  expenseId?: string;
  /** cidade sugerida para um gasto novo */
  stopId?: string;
  onClose(): void;
}) {
  const { data, update } = useStore();
  const trip = data.trips.find((t) => t.id === tripId)!;
  const places = placeMap(data);
  const existing = trip.expenses?.find((e) => e.id === expenseId);
  const curOf = (sid?: string) => {
    const s = trip.stops.find((x) => x.id === sid);
    return s ? stopCurrency(s, places) : HOME_CURRENCY;
  };
  const [description, setDescription] = useState(existing?.description ?? '');
  const [amount, setAmount] = useState<number | undefined>(existing?.amount);
  const [currency, setCurrency] = useState(existing?.currency ?? curOf(stopId));
  const [category, setCategory] = useState<BudgetCategory>(existing?.category ?? 'outros');
  const [sid, setSid] = useState(existing ? existing.stopId ?? '' : stopId ?? '');
  const [date, setDate] = useState(existing?.date ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const canSave = !!description.trim() && amount !== undefined;

  const save = () => {
    if (!canSave) return;
    update((d) => {
      const t = findTrip(d, tripId)!;
      t.expenses ??= [];
      const e = {
        id: existing?.id ?? uid(),
        description: description.trim(),
        amount: amount!,
        currency,
        category,
        stopId: sid || undefined,
        date: date || undefined,
        notes: notes.trim() || undefined,
      };
      const i = t.expenses.findIndex((x) => x.id === e.id);
      if (i >= 0) t.expenses[i] = e;
      else t.expenses.push(e);
    });
    onClose();
  };

  return (
    <Modal
      title={existing ? 'Editar gasto' : 'Novo gasto'}
      onClose={onClose}
      footer={
        <Footer
          onCancel={onClose}
          onSave={save}
          canSave={canSave}
          onDelete={
            existing
              ? () => {
                  update((d) => {
                    const t = findTrip(d, tripId)!;
                    t.expenses = (t.expenses ?? []).filter((x) => x.id !== existing.id);
                  });
                  onClose();
                }
              : undefined
          }
        />
      }
    >
      <Field label="Descrição">
        <input
          autoFocus
          value={description}
          placeholder="Ex.: Seguro viagem, chip de celular, jantar…"
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
      </Field>
      <div className="grid-2">
        <Field label="Valor">
          <MoneyInput
            amount={amount}
            currency={currency}
            onChange={(a, c) => {
              setAmount(a);
              setCurrency(c);
            }}
          />
        </Field>
        <Field label="Categoria">
          <select value={category} onChange={(e) => setCategory(e.target.value as BudgetCategory)}>
            {(Object.keys(BUDGET_LABEL) as BudgetCategory[]).map((k) => (
              <option key={k} value={k}>
                {BUDGET_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cidade">
          <select
            value={sid}
            onChange={(e) => {
              setSid(e.target.value);
              // gasto novo: acompanha a moeda local da cidade escolhida
              if (!existing && amount === undefined) setCurrency(curOf(e.target.value));
            }}
          >
            <option value="">Viagem toda</option>
            {trip.stops.map((s) => (
              <option key={s.id} value={s.id}>
                {places.get(s.placeId)?.name ?? '?'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Data (opcional)">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Observações" hint="Links (https://…) ficam clicáveis na tabela de gastos.">
        <textarea
          rows={3}
          value={notes}
          placeholder="Ex.: link de compra do ingresso, código da reserva…"
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
    </Modal>
  );
}
