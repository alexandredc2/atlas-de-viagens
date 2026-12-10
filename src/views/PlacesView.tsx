import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useStore } from '../store';
import { PlaceForm } from '../components/forms';
import { STATUS_LABEL, fmtCoord, nextVisit, normalize } from '../model';
import { rangeCompact } from '../utils/dates';
import type { PlaceStatus } from '../types';

type Filter = 'all' | PlaceStatus;

export function PlacesView() {
  const { data, setView, selectPlace } = useStore();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [form, setForm] = useState<null | { id?: string }>(null);

  const rows = useMemo(() => {
    const n = normalize(q);
    return data.places
      .filter((p) => filter === 'all' || p.status === filter)
      .filter((p) => !n || [p.name, p.country, p.region ?? ''].some((s) => normalize(s).includes(n)))
      .sort(
        (a, b) =>
          a.country.localeCompare(b.country, 'pt-BR') ||
          (a.region ?? '').localeCompare(b.region ?? '', 'pt-BR') ||
          a.name.localeCompare(b.name, 'pt-BR'),
      );
  }, [data.places, filter, q]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Lugares</p>
          <h1 className="title">Todos os lugares</h1>
          <p className="muted page-sub">{summary(data.places)}</p>
        </div>
        <button className="btn primary" onClick={() => setForm({})}>
          <Plus size={17} /> Marcar lugar
        </button>
      </header>

      <div className="row gap toolbar">
        <div className="segmented">
          {(['all', 'visited', 'planned', 'home'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? 'Todos' : STATUS_LABEL[f]}
            </button>
          ))}
        </div>
        <div className="search narrow">
          <Search size={16} />
          <input placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <table className="table">
        <thead>
          <tr>
            <th>Lugar</th>
            <th>Estado</th>
            <th>País</th>
            <th>Situação</th>
            <th>Próxima visita</th>
            <th>Coordenadas</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const next = nextVisit(p.id, data.trips);
            return (
              <tr key={p.id} onClick={() => setForm({ id: p.id })}>
                <td>
                  <span className={'dot ' + p.status} /> <strong>{p.name}</strong>
                </td>
                <td>{p.region || <span className="muted">—</span>}</td>
                <td>{p.country}</td>
                <td>
                  <span className={'badge ' + p.status}>{STATUS_LABEL[p.status]}</span>
                </td>
                <td>
                  {next ? (
                    <button
                      className="link-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setView({ name: 'trip', tripId: next.trip.id, stopId: next.stop.id });
                      }}
                    >
                      {next.trip.name} · {rangeCompact(next.stop.startDate, next.stop.endDate)}
                    </button>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td className="muted">
                  <button
                    className="link-btn muted"
                    title="Ver no globo"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectPlace(p.id);
                      setView({ name: 'atlas' });
                    }}
                  >
                    {fmtCoord(p.lat, p.lon)}
                  </button>
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                Nenhum lugar encontrado.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {form && <PlaceForm placeId={form.id} onClose={() => setForm(null)} />}
    </div>
  );
}

/** "9 lugares em 8 estados de 6 países" */
function summary(places: { region?: string; country: string }[]) {
  const n = places.length;
  const states = new Set(places.filter((p) => p.region).map((p) => normalize(p.country) + '|' + normalize(p.region!))).size;
  const countries = new Set(places.map((p) => normalize(p.country))).size;
  const pl = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  return `${pl(n, 'lugar', 'lugares')} em ${pl(states, 'estado', 'estados')} de ${pl(countries, 'país', 'países')}`;
}
