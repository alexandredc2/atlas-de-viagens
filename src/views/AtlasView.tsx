import { useMemo, useState } from 'react';
import { CalendarDays, Check, Plus, Route, Search } from 'lucide-react';
import type { Feature } from 'geojson';
import { countryShape, stateAt, stateInfo, stateShape } from '../utils/states';
import { useStore } from '../store';
import { Globe, type GlobeMarker, type GlobeRoute } from '../components/Globe';
import { PlaceForm, TripForm } from '../components/forms';
import { TripCard } from '../components/TripCard';
import {
  STATUS_LABEL,
  fmtCoord,
  homePlace,
  isUpcoming,
  nextVisit,
  normalize,
  placeMap,
  sortedTrips,
  stats,
  visitedCountries,
  visitedStates,
} from '../model';
import { rangeCompact } from '../utils/dates';
import type { Place } from '../types';

const ORDER: Record<Place['status'], number> = { home: 0, visited: 1, planned: 2 };

// Camadas do globo, lembradas entre sessões. Rotas começam desligadas.
const LAYERS_KEY = 'atlas-camadas';
const DEFAULT_LAYERS = { visited: true, planned: true, routes: false, states: true, visitedStates: true, visitedCountries: false };
type Layers = typeof DEFAULT_LAYERS;
function loadLayers(): Layers {
  try {
    return { ...DEFAULT_LAYERS, ...JSON.parse(localStorage.getItem(LAYERS_KEY) ?? '{}') };
  } catch {
    return DEFAULT_LAYERS;
  }
}

export function AtlasView() {
  const { data, selectedPlaceId, selectPlace, selectedStateKey, selectState, setView } = useStore();
  const [layers, setLayersState] = useState(loadLayers);
  const setLayers = (l: Layers) => {
    setLayersState(l);
    localStorage.setItem(LAYERS_KEY, JSON.stringify(l));
  };
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<{ lon: number; lat: number; key: string } | null>(null);
  const [placeForm, setPlaceForm] = useState<null | { id?: string; initial?: Partial<Place> }>(null);
  const [tripForm, setTripForm] = useState(false);

  const home = homePlace(data);
  const places = placeMap(data);
  const s = stats(data);
  const upcoming = sortedTrips(data.trips).filter((t) => isUpcoming(t));
  const selected = selectedPlaceId ? places.get(selectedPlaceId) : undefined;
  const vStates = useMemo(() => visitedStates(data), [data]);
  const filled = useMemo(
    () => [...vStates.keys()].map(stateShape).filter((f): f is NonNullable<typeof f> => !!f) as Feature[],
    [vStates],
  );
  const selectedShape = selectedStateKey ? stateShape(selectedStateKey) : null;
  const vCountries = useMemo(() => visitedCountries(data), [data]);
  const filledCountries = useMemo(
    () => [...vCountries.keys()].map(countryShape).filter((f): f is NonNullable<typeof f> => !!f) as Feature[],
    [vCountries],
  );

  const list = useMemo(() => {
    const n = normalize(query);
    return [...data.places]
      .filter((p) => !n || [p.name, p.country, p.region ?? ''].some((s) => normalize(s).includes(n)))
      .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name, 'pt-BR'));
  }, [data.places, query]);

  const markers: GlobeMarker[] = data.places
    .filter((p) => p.status === 'home' || (p.status === 'visited' ? layers.visited : layers.planned))
    .map((p) => ({ id: p.id, lon: p.lon, lat: p.lat, kind: p.status, label: p.name }));

  const routes: GlobeRoute[] = [];
  if (layers.routes && home) {
    const h: [number, number] = [home.lon, home.lat];
    if (layers.visited)
      for (const p of data.places)
        if (p.status === 'visited') routes.push({ id: 'v' + p.id, kind: 'done', coords: [h, [p.lon, p.lat]] });
    if (layers.planned)
      for (const t of upcoming) {
        const pts = t.stops.map((st) => places.get(st.placeId)).filter((p): p is Place => !!p);
        if (pts.length) routes.push({ id: 't' + t.id, kind: 'planned', coords: [h, ...pts.map((p) => [p.lon, p.lat] as [number, number])] });
      }
  }

  const pick = (id: string | null) => {
    selectPlace(id);
    const p = id ? places.get(id) : undefined;
    if (p) setFocus({ lon: p.lon, lat: p.lat, key: p.id + Date.now() });
  };

  return (
    <div className="atlas">
      {/* ── Painel esquerdo ── */}
      <aside className="panel left">
        <p className="eyebrow">Meu atlas</p>
        <h1 className="title">Por onde andei</h1>
        <div className="stats">
          <div className="stat">
            <strong className="orange">{s.countries}</strong>
            <span>{s.countries === 1 ? 'país' : 'países'}</span>
          </div>
          <div className="stat">
            <strong className="orange">{s.cities}</strong>
            <span>{s.cities === 1 ? 'cidade' : 'cidades'}</span>
          </div>
          <div className="stat">
            <strong className="blue">{s.planned}</strong>
            <span>{s.planned === 1 ? 'planejada' : 'planejadas'}</span>
          </div>
        </div>

        <div className="search">
          <Search size={16} />
          <input placeholder="Buscar cidade ou país…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        <p className="section-label">Camadas</p>
        <div className="layers">
          <label className="check">
            <input type="checkbox" checked={layers.visited} onChange={(e) => setLayers({ ...layers, visited: e.target.checked })} />
            <span className="dot visited" /> Lugares visitados
          </label>
          <label className="check">
            <input type="checkbox" checked={layers.planned} onChange={(e) => setLayers({ ...layers, planned: e.target.checked })} />
            <span className="dot planned" /> Lugares planejados
          </label>
          <label className="check">
            <input type="checkbox" checked={layers.routes} onChange={(e) => setLayers({ ...layers, routes: e.target.checked })} />
            <span className="dash" /> Rotas
          </label>
          <label className="check">
            <input type="checkbox" checked={layers.states} onChange={(e) => setLayers({ ...layers, states: e.target.checked })} />
            <span className="dash thin" /> Limites de estados
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={layers.visitedStates}
              onChange={(e) => setLayers({ ...layers, visitedStates: e.target.checked })}
            />
            <span className="swatch" /> Estados visitados
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={layers.visitedCountries}
              onChange={(e) => setLayers({ ...layers, visitedCountries: e.target.checked })}
            />
            <span className="swatch light" /> Países visitados
          </label>
        </div>

        <p className="section-label">Lugares</p>
        <ul className="place-list">
          {list.map((p) => (
            <li key={p.id} className={p.id === selectedPlaceId ? 'active' : ''} onClick={() => pick(p.id)}>
              <span className={'dot ' + p.status} />
              <div>
                <strong>{p.name}</strong>
                <small>
                  {p.country} · {STATUS_LABEL[p.status]}
                </small>
              </div>
            </li>
          ))}
          {list.length === 0 && <li className="empty">Nada encontrado.</li>}
        </ul>
      </aside>

      {/* ── Globo ── */}
      <section className="globe-area">
        <header className="globe-head">
          <div>
            <h2>Globo</h2>
            <p className="muted">Arraste para girar · clique num ponto para ver detalhes · duplo clique marca um lugar</p>
          </div>
          <div className="row gap">
            <button className="btn" onClick={() => setTripForm(true)}>
              <Route size={16} /> Nova rota
            </button>
            <button className="btn primary" onClick={() => setPlaceForm({})}>
              <Plus size={17} /> Marcar lugar
            </button>
          </div>
        </header>
        <Globe
          markers={markers}
          routes={routes}
          selectedId={selectedPlaceId}
          onSelect={pick}
          home={home ? [home.lon, home.lat] : undefined}
          focus={focus}
          showStates={layers.states}
          filledStates={layers.visitedStates ? filled : undefined}
          filledCountries={layers.visitedCountries ? filledCountries : undefined}
          selectedState={selectedShape}
          onSelectState={selectState}
          onDoubleClickPoint={(lon, lat) =>
            setPlaceForm({ initial: { lon, lat, status: 'visited', country: stateAt(lon, lat)?.country ?? '' } })
          }
          legend={
            <div className="legend">
              <span><i className="dot home" /> Casa</span>
              <span><i className="dot visited" /> Visitado</span>
              <span><i className="dot planned" /> Planejado</span>
              <span><i className="dash" /> Rota feita</span>
              <span><i className="dash dashed" /> Rota planejada</span>
              {layers.visitedStates && <span><i className="swatch" /> Estado visitado</span>}
              {layers.visitedCountries && <span><i className="swatch light" /> País visitado</span>}
            </div>
          }
        />
      </section>

      {/* ── Painel direito ── */}
      <aside className="panel right">
        {selected ? (
          <PlaceCard place={selected} onEdit={() => setPlaceForm({ id: selected.id })} />
        ) : selectedStateKey ? (
          <StateCard
            stateKey={selectedStateKey}
            visit={vStates.get(selectedStateKey)}
            onPlace={pick}
            onClose={() => selectState(null)}
          />
        ) : (
          <div className="card hint-card">
            <p>Clique num lugar ou num estado no globo para ver os detalhes.</p>
          </div>
        )}

        <div className="section-row">
          <p className="section-label">Próximas viagens</p>
          <button className="link-btn" onClick={() => setTripForm(true)}>
            + Nova viagem
          </button>
        </div>
        <div className="stack">
          {upcoming.map((t) => (
            <TripCard key={t.id} trip={t} compact />
          ))}
          {upcoming.length === 0 && <p className="muted small">Nenhuma viagem planejada ainda.</p>}
        </div>
      </aside>

      {placeForm && (
        <PlaceForm
          placeId={placeForm.id}
          initial={placeForm.initial}
          onClose={() => setPlaceForm(null)}
          onSaved={(id) => selectPlace(id)}
        />
      )}
      {tripForm && (
        <TripForm onClose={() => setTripForm(false)} onSaved={(id) => setView({ name: 'trip', tripId: id })} />
      )}
    </div>
  );
}

function PlaceCard({ place, onEdit }: { place: Place; onEdit(): void }) {
  const { data, setView } = useStore();
  const next = nextVisit(place.id, data.trips);
  const [showNotes, setShowNotes] = useState(false);

  return (
    <div className="card place-card">
      <div className="row gap-sm">
        <span className={'badge ' + place.status}>{STATUS_LABEL[place.status]}</span>
        <span className="muted small">{fmtCoord(place.lat, place.lon)}</span>
      </div>
      <h2>{place.name}</h2>
      <p className="muted">{[place.region, place.country].filter(Boolean).join(', ')}</p>
      {next && (
        <button className="next-visit" onClick={() => setView({ name: 'trip', tripId: next.trip.id, stopId: next.stop.id })}>
          <CalendarDays size={16} />
          {place.status === 'visited' ? 'Volta em' : 'Planejado para'} {rangeCompact(next.stop.startDate, next.stop.endDate)}
        </button>
      )}
      {place.status === 'home' && <p className="muted small">Sua casa · ponto de partida das rotas</p>}
      {place.highlights.length > 0 && (
        <div className="chips">
          {place.highlights.map((h) => (
            <span key={h} className="chip">
              {h}
            </span>
          ))}
        </div>
      )}
      {showNotes && <p className="notes">{place.notes || 'Sem notas ainda.'}</p>}
      <div className="grid-2 tight">
        <button className="btn" onClick={() => setShowNotes((v) => !v)}>
          {showNotes ? 'Ocultar notas' : 'Notas'}
        </button>
        <button className="btn" onClick={onEdit}>
          Editar
        </button>
      </div>
    </div>
  );
}

function StateCard({
  stateKey,
  visit,
  onPlace,
  onClose,
}: {
  stateKey: string;
  visit?: { places: string[]; manual: boolean };
  onPlace(id: string): void;
  onClose(): void;
}) {
  const { data, update } = useStore();
  const st = stateInfo(stateKey);
  if (!st) return null;
  const inState = data.places.filter((p) => stateAt(p.lon, p.lat)?.key === stateKey);
  const auto = (visit?.places.length ?? 0) > 0;
  const manual = !!visit?.manual;

  const toggle = () =>
    update((d) => {
      const list = (d.visitedStates ??= []);
      const i = list.indexOf(stateKey);
      if (i >= 0) list.splice(i, 1);
      else list.push(stateKey);
    });

  return (
    <div className="card place-card">
      <div className="row gap-sm">
        <span className={'badge ' + (visit ? 'visited' : 'neutral')}>{visit ? 'Estado visitado' : 'Não visitado'}</span>
        <button className="link-btn muted small push-right" onClick={onClose}>
          Fechar
        </button>
      </div>
      <h2>{st.name}</h2>
      <p className="muted">{st.country}</p>

      {auto && (
        <p className="small muted state-why">
          Colorido porque você esteve em {visit!.places.join(', ')}.
        </p>
      )}

      {inState.length > 0 && (
        <div className="chips">
          {inState.map((p) => (
            <button key={p.id} className="chip" onClick={() => onPlace(p.id)}>
              <span className={'dot ' + p.status} /> {p.name}
            </button>
          ))}
        </div>
      )}

      {auto ? (
        <p className="small muted">Para descolorir, mude a situação dos lugares acima.</p>
      ) : (
        <button className={'btn ' + (manual ? '' : 'primary')} onClick={toggle}>
          {manual ? (
            'Desmarcar como visitado'
          ) : (
            <>
              <Check size={16} /> Marcar como visitado
            </>
          )}
        </button>
      )}
    </div>
  );
}
