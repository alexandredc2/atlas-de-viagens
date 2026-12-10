import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useStore } from '../store';
import { isUpcoming, normalize, visitedCountries, visitedStates } from '../model';
import { allCountries, countryName, stateAt, statesOf } from '../utils/states';
import type { Place } from '../types';

/** Total de países usado como referência (193 membros da ONU + Vaticano e Palestina) */
const WORLD_COUNTRIES = 195;

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function StatsView() {
  const { data, update, selectPlace, setView } = useStore();
  const [country, setCountry] = useState<string | null>(null);

  const vCountries = useMemo(() => visitedCountries(data), [data]);
  const vStates = useMemo(() => visitedStates(data), [data]);

  // país (chave do Natural Earth) de cada lugar
  const placeCountry = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of data.places) {
      const k = stateAt(p.lon, p.lat)?.countryKey;
      if (k) m.set(p.id, k);
    }
    return m;
  }, [data.places]);

  const seen = data.places.filter((p) => p.status !== 'planned');
  const planned = data.places.filter((p) => p.status === 'planned');

  // linhas por país: visitados e com planos
  const rows = useMemo(() => {
    const keys = new Set<string>([...vCountries.keys(), ...planned.map((p) => placeCountry.get(p.id)).filter((k): k is string => !!k)]);
    return [...keys]
      .map((key) => {
        const states = statesOf(key);
        const visitedSt = states.filter((s) => vStates.has(s.key)).length;
        const inC = data.places.filter((p) => placeCountry.get(p.id) === key);
        return {
          key,
          name: countryName(key),
          visited: vCountries.has(key),
          states: states.length,
          visitedSt,
          cities: inC.filter((p) => p.status !== 'planned').length,
          planned: inC.filter((p) => p.status === 'planned').length,
        };
      })
      .sort((a, b) => Number(b.visited) - Number(a.visited) || b.cities - a.cities || a.name.localeCompare(b.name, 'pt-BR'));
  }, [vCountries, vStates, planned, placeCountry, data.places]);

  const openPlace = (id: string) => {
    selectPlace(id);
    setView({ name: 'atlas' });
  };

  return (
    <div className="page stats-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Estatísticas</p>
          <h1 className="title">{country ? countryName(country) : 'Pelo mundo'}</h1>
        </div>
      </header>

      <div className="row gap toolbar">
        <div className="segmented">
          <button className={!country ? 'on' : ''} onClick={() => setCountry(null)}>
            Mundo
          </button>
          <button className={country ? 'on' : ''} onClick={() => setCountry(country ?? rows[0]?.key ?? null)}>
            Por país
          </button>
        </div>
        {country && (
          <select className="select" value={country} onChange={(e) => setCountry(e.target.value)}>
            {rows.length > 0 && (
              <optgroup label="No seu atlas">
                {rows.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Todos os países">
              {allCountries().map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          </select>
        )}
      </div>

      {!country ? (
        <>
          <div className="kpis">
            <Kpi
              label="Países visitados"
              value={vCountries.size}
              of={WORLD_COUNTRIES}
              note={`${pct(vCountries.size, WORLD_COUNTRIES)}% dos ${WORLD_COUNTRIES} países do mundo`}
            />
            <Kpi
              label="Estados visitados"
              value={vStates.size}
              of={rows.filter((r) => r.visited).reduce((a, r) => a + r.states, 0)}
              note="dos estados dos países que você visitou"
            />
            <Kpi label="Cidades visitadas" value={seen.length} note={plural(planned.length, 'cidade planejada', 'cidades planejadas')} />
            <Kpi
              label="Viagens"
              value={data.trips.length}
              note={plural(data.trips.filter((t) => isUpcoming(t)).length, 'por vir', 'por vir')}
            />
          </div>

          <p className="section-label spaced">Por país</p>
          <table className="table">
            <thead>
              <tr>
                <th>País</th>
                <th>Estados visitados</th>
                <th className="num">Cidades visitadas</th>
                <th className="num">Planejadas</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} onClick={() => setCountry(r.key)}>
                  <td>
                    <span className={'dot ' + (r.visited ? 'visited' : 'planned')} /> <strong>{r.name}</strong>
                  </td>
                  <td>
                    <div className="meter-cell">
                      <Meter value={pct(r.visitedSt, r.states)} />
                      <span>
                        {r.visitedSt} de {r.states} · {pct(r.visitedSt, r.states)}%
                      </span>
                    </div>
                  </td>
                  <td className="num">{r.cities}</td>
                  <td className="num">{r.planned}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    Marque lugares no atlas para ver as estatísticas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      ) : (
        <CountryStats
          countryKey={country}
          places={data.places.filter((p) => placeCountry.get(p.id) === country)}
          vStates={vStates}
          trips={data.trips.filter((t) => t.stops.some((s) => {
            const p = data.places.find((x) => x.id === s.placeId);
            return p && placeCountry.get(p.id) === country;
          })).length}
          onToggleState={(key) =>
            update((d) => {
              const list = (d.visitedStates ??= []);
              const i = list.indexOf(key);
              if (i >= 0) list.splice(i, 1);
              else list.push(key);
            })
          }
          onPlace={openPlace}
        />
      )}
    </div>
  );
}

function CountryStats({
  countryKey,
  places,
  vStates,
  trips,
  onToggleState,
  onPlace,
}: {
  countryKey: string;
  places: Place[];
  vStates: Map<string, { places: string[]; manual: boolean }>;
  trips: number;
  onToggleState(key: string): void;
  onPlace(id: string): void;
}) {
  const states = statesOf(countryKey);
  const visited = states.filter((s) => vStates.has(s.key));
  const seen = places.filter((p) => p.status !== 'planned');
  const planned = places.filter((p) => p.status === 'planned');
  const sorted = (l: Place[]) => [...l].sort((a, b) => normalize(a.name).localeCompare(normalize(b.name)));

  return (
    <>
      <div className="kpis">
        <Kpi
          label="Estados visitados"
          value={visited.length}
          of={states.length}
          note={`${pct(visited.length, states.length)}% do país`}
        />
        <Kpi label="Cidades visitadas" value={seen.length} />
        <Kpi label="Cidades planejadas" value={planned.length} />
        <Kpi label="Viagens com paradas aqui" value={trips} />
      </div>

      <div className="section-row spaced-row">
        <p className="section-label">Estados e regiões</p>
        <span className="muted small">Clique para marcar ou desmarcar um estado como visitado</span>
      </div>
      <div className="state-grid">
        {states.map((s) => {
          const v = vStates.get(s.key);
          const auto = (v?.places.length ?? 0) > 0;
          return (
            <button
              key={s.key}
              className={'state-chip' + (v ? ' on' : '')}
              disabled={auto}
              title={auto ? `Visitado: ${v!.places.join(', ')}` : v ? 'Marcado à mão. Clique para desmarcar' : 'Clique para marcar como visitado'}
              onClick={() => onToggleState(s.key)}
            >
              {v && <Check size={13} />} {s.name}
            </button>
          );
        })}
      </div>

      <div className="grid-2 spaced-row">
        <div>
          <p className="section-label">Cidades visitadas</p>
          <PlaceList list={sorted(seen)} onPlace={onPlace} empty="Nenhuma ainda." />
        </div>
        <div>
          <p className="section-label">Cidades planejadas</p>
          <PlaceList list={sorted(planned)} onPlace={onPlace} empty="Nenhuma planejada." />
        </div>
      </div>
    </>
  );
}

function PlaceList({ list, onPlace, empty }: { list: Place[]; onPlace(id: string): void; empty: string }) {
  if (!list.length) return <p className="muted small">{empty}</p>;
  return (
    <ul className="stat-places">
      {list.map((p) => (
        <li key={p.id} onClick={() => onPlace(p.id)}>
          <span className={'dot ' + p.status} />
          <strong>{p.name}</strong>
          <small className="muted">{p.region}</small>
        </li>
      ))}
    </ul>
  );
}

function Kpi({ label, value, of, note }: { label: string; value: number; of?: number; note?: string }) {
  return (
    <div className="card kpi">
      <span className="kpi-label">{label}</span>
      <div className="kpi-value">
        <strong>{value}</strong>
        {of !== undefined && <span className="muted"> de {of}</span>}
      </div>
      {of !== undefined && <Meter value={pct(value, of)} />}
      {note && <span className="kpi-note">{note}</span>}
    </div>
  );
}

function Meter({ value }: { value: number }) {
  return (
    <div className="meter" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="meter-fill" style={{ width: `${Math.min(100, Math.max(value > 0 ? 2 : 0, value))}%` }} />
    </div>
  );
}
