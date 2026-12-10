import { AlertTriangle } from 'lucide-react';
import { useStore } from '../store';
import type { Trip } from '../types';
import { overlapping, placeMap, tripCities, tripNights, tripProgress, tripRange } from '../model';
import { dayMonth, plural, rangeArrow, rangeCompact } from '../utils/dates';
import { Avatars, Progress } from './ui';

export function TripCard({ trip, compact }: { trip: Trip; compact?: boolean }) {
  const { data, setView } = useStore();
  const places = placeMap(data);
  const r = tripRange(trip);
  const cities = tripCities(trip, places);
  const progress = tripProgress(trip);
  const clash = overlapping(trip, data.trips);
  const open = () => setView({ name: 'trip', tripId: trip.id });

  return (
    <article className={'trip-card' + (compact ? ' compact' : '')} onClick={open}>
      <header className="trip-card-head">
        <h3>{trip.name}</h3>
        <span className="link">Abrir roteiro →</span>
      </header>
      <p className="trip-card-meta">
        {rangeArrow(r.start, r.end, !compact)}
        {cities.length > 0 && <> · {plural(cities.length, 'cidade', 'cidades')}</>} · {plural(tripNights(trip), 'noite', 'noites')}
      </p>
      {cities.length > 0 && <p className="trip-card-cities">{cities.join(' → ')}</p>}
      {!compact && trip.travelers.length > 0 && <Avatars people={trip.travelers} size={26} />}
      <Progress value={progress} />
      <p className="trip-card-progress">Planejamento {progress}%</p>
      {clash.map((c) => (
        <div key={c.trip.id} className="warning">
          <AlertTriangle size={15} />
          <span>
            Datas se sobrepõem a {c.trip.name} ({sameMonth(c.start, c.end) ? rangeCompact(c.start, c.end).replace(/ \d{4}$/, '') : `${dayMonth(c.start)} – ${dayMonth(c.end)}`})
          </span>
        </div>
      ))}
    </article>
  );
}

const sameMonth = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7);
