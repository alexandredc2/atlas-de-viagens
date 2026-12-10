import { useEffect } from 'react';
import { useStore } from './store';
import { Sidebar } from './components/Sidebar';
import { AtlasView } from './views/AtlasView';
import { TripsView } from './views/TripsView';
import { TripView } from './views/TripView';
import { PlacesView } from './views/PlacesView';
import { SettingsView } from './views/SettingsView';
import { StatsView } from './views/StatsView';
import { isDesktop } from './api';
import { AttachmentViewer } from './web/AttachmentViewer';

export function App() {
  const { loaded, load, view, saveError } = useStore();

  useEffect(() => {
    load();
  }, [load]);

  if (!loaded) return <div className="app loading" />;

  return (
    <div className="app">
      <Sidebar />
      <main className="content">
        {view.name === 'atlas' && <AtlasView />}
        {view.name === 'trips' && <TripsView />}
        {view.name === 'trip' && <TripView tripId={view.tripId} stopId={view.stopId} />}
        {view.name === 'places' && <PlacesView />}
        {view.name === 'stats' && <StatsView />}
        {view.name === 'settings' && <SettingsView />}
      </main>
      {!isDesktop && <AttachmentViewer />}
      {saveError && <div className="toast error">Não foi possível salvar: {saveError}</div>}
    </div>
  );
}
