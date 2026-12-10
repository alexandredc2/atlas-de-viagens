import { BarChart3, BookOpen, Globe2, MapPin, Route, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStore, type View } from '../store';

function Item({ icon, label, active, onClick, disabled }: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  onClick?(): void;
  disabled?: boolean;
}) {
  return (
    <button
      className={'side-btn' + (active ? ' active' : '')}
      onClick={onClick}
      disabled={disabled}
      title={disabled ? `${label} (em breve)` : label}
      aria-label={label}
    >
      {icon}
    </button>
  );
}

export function Sidebar() {
  const { view, setView } = useStore();
  const go = (v: View) => () => setView(v);
  const is = (...names: View['name'][]) => names.includes(view.name);

  return (
    <nav className="sidebar">
      <button className="logo" onClick={go({ name: 'atlas' })} title="Atlas de Viagens">
        <Globe2 size={22} />
      </button>
      <Item icon={<Globe2 size={20} />} label="Globo" active={is('atlas')} onClick={go({ name: 'atlas' })} />
      <Item icon={<Route size={20} />} label="Viagens" active={is('trips', 'trip')} onClick={go({ name: 'trips' })} />
      <Item icon={<MapPin size={20} />} label="Lugares" active={is('places')} onClick={go({ name: 'places' })} />
      <Item icon={<BookOpen size={20} />} label="Diário" disabled />
      <Item icon={<BarChart3 size={20} />} label="Estatísticas" active={is('stats')} onClick={go({ name: 'stats' })} />
      <div className="grow" />
      <Item icon={<Settings size={20} />} label="Configurações" active={is('settings')} onClick={go({ name: 'settings' })} />
    </nav>
  );
}
