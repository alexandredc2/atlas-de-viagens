import { useMemo } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import { world50m } from '../utils/world';
import { stateLines } from '../utils/states';
import { useSize } from '../utils/useSize';

export interface RoutePoint {
  id: string;
  lon: number;
  lat: number;
  label: string;
  active?: boolean;
}

interface Props {
  points: RoutePoint[];
  showLabels?: boolean;
  onPick?(id: string): void;
  className?: string;
}

/** Mapa plano enquadrado nas paradas da viagem */
export function RouteMap({ points, showLabels, onPick, className }: Props) {
  const [ref, { width: w, height: h }] = useSize<HTMLDivElement>();

  const projection = useMemo(() => {
    if (!w || !h) return null;
    const pad = Math.min(w, h) * 0.18;
    const p = geoMercator().clipExtent([
      [0, 0],
      [w, h],
    ]);
    if (points.length === 0) {
      return p.center([0, 20]).scale(w / 6.5).translate([w / 2, h / 2]);
    }
    if (points.length === 1) {
      return p.center([points[0].lon, points[0].lat]).scale(1800).translate([w / 2, h / 2]);
    }
    p.fitExtent(
      [
        [pad, pad],
        [w - pad, h - pad],
      ],
      { type: 'MultiPoint', coordinates: points.map((q) => [q.lon, q.lat]) },
    );
    // evita zoom exagerado quando as cidades são muito próximas
    if (p.scale() > 6000) {
      const c = p.invert?.([w / 2, h / 2]);
      p.scale(6000);
      if (c) p.center(c).translate([w / 2, h / 2]).rotate([0, 0]);
    }
    return p;
  }, [w, h, points]);

  const path = projection ? geoPath(projection) : null;
  const xy = points.map((q) => ({ ...q, pt: projection?.([q.lon, q.lat]) ?? [0, 0] }));

  return (
    <div className={'route-map ' + (className ?? '')} ref={ref}>
      {path && (
        <svg width={w} height={h}>
          <rect width={w} height={h} fill="#132447" />
          <path d={path(world50m.land) ?? ''} fill="#28467a" stroke="#1d3763" strokeWidth={0.6} />
          <path d={path(stateLines) ?? ''} fill="none" stroke="#6a8bc6" strokeOpacity={0.5} strokeWidth={0.7} />
          <path d={path(world50m.borders) ?? ''} fill="none" stroke="#1b3360" strokeWidth={0.8} />
          {xy.length > 1 && (
            <polyline
              points={xy.map((q) => q.pt.join(',')).join(' ')}
              fill="none"
              stroke="#5aa9ff"
              strokeWidth={1.8}
              strokeDasharray="5 5"
            />
          )}
          {xy.map((q, i) => (
            <g
              key={q.id}
              transform={`translate(${q.pt[0]},${q.pt[1]})`}
              className={onPick ? 'pointer' : undefined}
              onClick={() => onPick?.(q.id)}
            >
              <circle r={14} fill="transparent" />
              {q.active ? (
                <circle r={7.5} fill="#5aa9ff" stroke="#0b1220" strokeWidth={2} />
              ) : (
                <circle r={5.5} fill="#132447" stroke="#5aa9ff" strokeWidth={2} />
              )}
              {showLabels && (
                <text x={11} y={4} fill="#e6ebf5" fontSize={12.5} fontWeight={600} className="map-label">
                  {i + 1}. {q.label}
                </text>
              )}
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}
