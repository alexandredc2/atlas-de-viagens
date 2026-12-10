import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useStore } from '../store';
import { TripCard } from '../components/TripCard';
import { TripForm } from '../components/forms';
import { isUpcoming, sortedTrips } from '../model';

export function TripsView() {
  const { data, setView } = useStore();
  const [creating, setCreating] = useState(false);
  const all = sortedTrips(data.trips);
  const upcoming = all.filter((t) => isUpcoming(t));
  const past = all.filter((t) => !isUpcoming(t)).reverse();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Viagens</p>
          <h1 className="title">Minhas viagens</h1>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>
          <Plus size={17} /> Nova viagem
        </button>
      </header>

      <p className="section-label">Próximas</p>
      {upcoming.length ? (
        <div className="trip-grid">
          {upcoming.map((t) => (
            <TripCard key={t.id} trip={t} />
          ))}
        </div>
      ) : (
        <p className="muted">Nenhuma viagem futura. Que tal planejar a próxima?</p>
      )}

      {past.length > 0 && (
        <>
          <p className="section-label spaced">Passadas</p>
          <div className="trip-grid">
            {past.map((t) => (
              <TripCard key={t.id} trip={t} />
            ))}
          </div>
        </>
      )}

      {creating && <TripForm onClose={() => setCreating(false)} onSaved={(id) => setView({ name: 'trip', tripId: id })} />}
    </div>
  );
}
