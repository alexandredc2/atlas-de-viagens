import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from 'd3-geo';
import { Home, Minus, Plus } from 'lucide-react';
import type { Feature } from 'geojson';
import { world110m, world50m } from '../utils/world';
import { stateAt, stateLines } from '../utils/states';
import { decimate, prepare, splitLines, viewRadius, visible as cullVisible, type CullSet } from '../utils/cull';

// Geometrias pré-processadas para descartar o que está fora da vista (montadas no 1º uso)
let sets: { c50: CullSet; b50: CullSet; st: CullSet; stLo: CullSet } | null = null;
function cullSets() {
  sets ??= {
    c50: prepare(world50m.countries),
    b50: prepare(splitLines(world50m.borders)),
    st: prepare(splitLines(stateLines)),
    stLo: prepare(decimate(splitLines(stateLines), 4)),
  };
  return sets;
}
import { useSize } from '../utils/useSize';

export interface GlobeMarker {
  id: string;
  lon: number;
  lat: number;
  kind: 'home' | 'visited' | 'planned';
  label: string;
}

export interface GlobeRoute {
  id: string;
  coords: [number, number][];
  kind: 'done' | 'planned';
}

interface Props {
  markers: GlobeMarker[];
  routes: GlobeRoute[];
  selectedId: string | null;
  onSelect(id: string | null): void;
  onDoubleClickPoint?(lon: number, lat: number): void;
  home?: [number, number];
  /** quando muda, o globo gira até este ponto */
  focus?: { lon: number; lat: number; key: string } | null;
  /** desenhar limites de estados/províncias */
  showStates?: boolean;
  /** conteúdo da barra inferior (legenda) */
  legend?: ReactNode;
  /** áreas pintadas como estados visitados */
  filledStates?: Feature[];
  /** áreas pintadas como países visitados (tom mais suave, por baixo dos estados) */
  filledCountries?: Feature[];
  /** estado selecionado (contorno destacado) */
  selectedState?: Feature | null;
  /** clique numa área de terra sem marcador */
  onSelectState?(key: string | null): void;
}

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 12;
/** a partir deste zoom usa o mapa-múndi mais detalhado */
const DETAIL_ZOOM = 2.5;

const graticule = geoGraticule10();
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function Globe({ markers, routes, selectedId, onSelect, onDoubleClickPoint, home, focus, legend, showStates, filledStates, filledCountries, selectedState, onSelectState }: Props) {
  const [wrapRef, size] = useSize<HTMLDivElement>();
  // centro visível [lon, lat]
  // vista inicial enquadrando América do Sul e Europa, como no mockup
  const [center, setCenter] = useState<[number, number]>([-25, 18]);
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<string | null>(null);
  // enquanto arrasta, usa o mapa simples (mais leve); ao soltar, volta o detalhado
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; c: [number, number]; moved: boolean } | null>(null);
  /** dedos na tela (pinça para zoom no celular) */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const anim = useRef<number>(0);

  const w = size.width;
  const h = size.height;
  const r = (Math.min(w, h) / 2) * 0.82 * zoom;

  const projection = useMemo(
    () =>
      geoOrthographic()
        .rotate([-center[0], -center[1]])
        .translate([w / 2, h / 2])
        .scale(r)
        .clipAngle(90)
        // corta o desenho na área visível: com zoom alto, quase tudo fica fora da tela
        .clipExtent([
          [-10, -10],
          [w + 10, h + 10],
        ]),
    [center, w, h, r],
  );
  const path = useMemo(() => geoPath(projection), [projection]);
  // só o que aparece na tela entra no desenho
  const view = useMemo(() => {
    const cs = cullSets();
    const detail = zoom >= DETAIL_ZOOM && !dragging;
    const vr = viewRadius(Math.hypot(w, h) / 2, r);
    // no mapa simples o contorno único é mais barato que países separados
    return {
      land: detail ? cullVisible(cs.c50, center, vr) : world110m.land,
      borders: detail ? cullVisible(cs.b50, center, vr) : world110m.borders,
      states: cullVisible(zoom < 2 ? cs.stLo : cs.st, center, vr),
    };
  }, [center, zoom, w, h, r, dragging]);

  function flyTo(lon: number, lat: number) {
    cancelAnimationFrame(anim.current);
    const interp = geoInterpolate(center, [lon, lat]);
    const t0 = performance.now();
    const dur = 700;
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      setCenter(interp(e) as [number, number]);
      if (t < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }

  useEffect(() => {
    if (focus) flyTo(focus.lon, focus.lat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  const visible = (lon: number, lat: number) => geoDistance([lon, lat], center) < Math.PI / 2 - 0.03;

  const projected = markers
    .filter((m) => visible(m.lon, m.lat))
    .map((m) => {
      const p = projection([m.lon, m.lat]);
      return p ? { ...m, x: p[0], y: p[1] } : null;
    })
    .filter((m): m is GlobeMarker & { x: number; y: number } => !!m);

  function hit(ev: React.PointerEvent | React.MouseEvent) {
    const rect = (ev.currentTarget as SVGElement).getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    let best: string | null = null;
    // dedo é menos preciso que o mouse
    let bestD = 'pointerType' in ev && ev.pointerType === 'touch' ? 24 : 12;
    for (const m of projected) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < bestD) {
        bestD = d;
        best = m.id;
      }
    }
    return { id: best, x, y };
  }

  function onPointerDown(ev: React.PointerEvent<SVGSVGElement>) {
    cancelAnimationFrame(anim.current);
    try {
      (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    } catch {
      /* ponteiro já liberado */
    }
    pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.current.size === 2) {
      // segundo dedo: começa a pinça e cancela o arrasto
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: zoomRef.current };
      drag.current = null;
      setDragging(false);
      return;
    }
    drag.current = { x: ev.clientX, y: ev.clientY, c: center, moved: false };
  }

  function onPointerMove(ev: React.PointerEvent<SVGSVGElement>) {
    if (pointers.current.has(ev.pointerId)) pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      setZoom(clamp((pinch.current.zoom * dist) / pinch.current.dist, MIN_ZOOM, MAX_ZOOM));
      return;
    }
    const d = drag.current;
    if (!d) {
      setHover(hit(ev).id);
      return;
    }
    const dx = ev.clientX - d.x;
    const dy = ev.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) > 3) {
      d.moved = true;
      setDragging(true);
    }
    const k = 180 / Math.PI / r;
    setCenter([((d.c[0] - dx * k + 540) % 360) - 180, clamp(d.c[1] + dy * k, -85, 85)]);
  }

  function onPointerUp(ev: React.PointerEvent<SVGSVGElement>) {
    pointers.current.delete(ev.pointerId);
    if (pinch.current) {
      // terminou a pinça: só zera quando todos os dedos saírem
      if (pointers.current.size === 0) pinch.current = null;
      drag.current = null;
      return;
    }
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d && !d.moved) {
      const { id, x, y } = hit(ev);
      if (id) onSelect(id);
      else if (onSelectState && Math.hypot(x - w / 2, y - h / 2) <= r) {
        const ll = projection.invert?.([x, y]);
        if (ll) onSelectState(stateAt(ll[0], ll[1], false)?.key ?? null);
      }
    }
  }

  function onDoubleClick(ev: React.MouseEvent<SVGSVGElement>) {
    if (!onDoubleClickPoint) return;
    const { id, x, y } = hit(ev);
    if (id) return;
    if (Math.hypot(x - w / 2, y - h / 2) > r) return;
    const ll = projection.invert?.([x, y]);
    if (ll) onDoubleClickPoint(ll[0], ll[1]);
  }

  function onWheel(ev: React.WheelEvent) {
    setZoom((z) => clamp(z * (ev.deltaY > 0 ? 0.88 : 1.14), MIN_ZOOM, MAX_ZOOM));
  }

  const labelFor = (m: { id: string; kind: string }) => m.id === selectedId || m.id === hover || m.kind === 'home';

  return (
    <div className="globe-box">
    <div className="globe-wrap" ref={wrapRef}>
      {w > 0 && (
        <svg
          width={w}
          height={h}
          className={hover ? 'globe-svg pointer' : 'globe-svg'}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={onDoubleClick}
          onWheel={onWheel}
        >
          <defs>
            <radialGradient id="ocean" cx="42%" cy="38%" r="65%">
              <stop offset="0%" stopColor="#1d3a6b" />
              <stop offset="70%" stopColor="#132b54" />
              <stop offset="100%" stopColor="#0d1f40" />
            </radialGradient>
            <radialGradient id="halo" cx="50%" cy="50%" r="50%">
              <stop offset="80%" stopColor="#3b82f6" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="pulse">
              <stop offset="0%" stopColor="#f5a524" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#f5a524" stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle cx={w / 2} cy={h / 2} r={r * 1.08} fill="url(#halo)" />
          <path d={path({ type: 'Sphere' }) ?? ''} fill="url(#ocean)" stroke="#2c4a7e" strokeWidth={1} />
          <path d={path(graticule) ?? ''} fill="none" stroke="#3a5a90" strokeOpacity={0.35} strokeWidth={0.6} />
          <path d={path(view.land) ?? ''} fill="#2a4a7f" stroke="#1a3360" strokeWidth={0.4} />
          {filledCountries?.map((f, i) => (
            <path key={'c' + i} d={path(f) ?? ''} fill="#ffa514" fillOpacity={0.4} stroke="#ffc35c" strokeOpacity={0.6} strokeWidth={0.8} />
          ))}
          {filledStates?.map((f, i) => (
            <path key={i} d={path(f) ?? ''} fill="#ffb02e" fillOpacity={0.72} stroke="#ffd08a" strokeOpacity={0.9} strokeWidth={0.9} />
          ))}
          {showStates && (
            <path d={path(view.states) ?? ''} fill="none" stroke="#6a8bc6" strokeOpacity={0.55} strokeWidth={0.6} />
          )}
          <path d={path(view.borders) ?? ''} fill="none" stroke="#183058" strokeWidth={0.6} />
          {selectedState && (
            <path d={path(selectedState) ?? ''} fill="#ffffff" fillOpacity={0.1} stroke="#e8edf7" strokeWidth={1.4} pointerEvents="none" />
          )}

          {routes.map((rt) => (
            <path
              key={rt.id}
              d={path({ type: 'LineString', coordinates: rt.coords }) ?? ''}
              fill="none"
              stroke={rt.kind === 'done' ? '#f5a524' : '#5aa9ff'}
              strokeWidth={rt.kind === 'done' ? 2.2 : 1.6}
              strokeDasharray={rt.kind === 'planned' ? '6 6' : undefined}
              strokeLinecap="round"
              opacity={0.95}
            />
          ))}

          {projected.map((m) => {
            const sel = m.id === selectedId;
            return (
              <g key={m.id} transform={`translate(${m.x},${m.y})`}>
                {sel && <circle r={16} fill="url(#pulse)" />}
                {m.kind === 'home' && <circle r={5.5} fill="#fff" stroke="#0b1220" strokeWidth={2} />}
                {m.kind === 'visited' && <circle r={sel ? 7 : 6} fill="#f5a524" stroke="#0b1220" strokeWidth={2} />}
                {m.kind === 'planned' && (
                  <circle r={sel ? 6 : 5} fill="#0f1d38" stroke="#5aa9ff" strokeWidth={sel ? 2.4 : 1.8} />
                )}
              </g>
            );
          })}

          {projected.filter(labelFor).map((m) => {
            const tw = m.label.length * 7 + 16;
            return (
              <g key={'l' + m.id} transform={`translate(${m.x + 12},${m.y - 11})`} pointerEvents="none">
                <rect width={tw} height={22} rx={5} fill="#0b1426" fillOpacity={0.92} stroke="#24365a" />
                <text x={8} y={15} fill="#e6ebf5" fontSize={12} fontWeight={600}>
                  {m.label}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      <div className="globe-controls">
        <button className="icon-btn" title="Aproximar" onClick={() => setZoom((z) => clamp(z * 1.35, MIN_ZOOM, MAX_ZOOM))}>
          <Plus size={18} />
        </button>
        <button className="icon-btn" title="Afastar" onClick={() => setZoom((z) => clamp(z / 1.35, MIN_ZOOM, MAX_ZOOM))}>
          <Minus size={18} />
        </button>
        <button
          className="icon-btn"
          title="Voltar para casa"
          onClick={() => {
            setZoom(1);
            if (home) flyTo(home[0], home[1]);
          }}
        >
          <Home size={17} />
        </button>
      </div>

    </div>
      <div className="globe-foot">
        {legend}
        <div className="globe-readout">
          Centro {Math.abs(center[1]).toFixed(0)}°{center[1] >= 0 ? 'N' : 'S'} · {Math.abs(center[0]).toFixed(0)}°
          {center[0] >= 0 ? 'L' : 'O'} · {Math.round(zoom * 100)}%
        </div>
      </div>
    </div>
  );
}
