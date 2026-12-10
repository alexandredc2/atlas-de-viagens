import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FileText, Globe2, ImagePlus, Loader2, Paperclip, X } from 'lucide-react';
import { CITIES } from '../data/cities';
import { normalize } from '../model';
import type { Attachment, Place } from '../types';
import { canAttach, isDesktop, storage, type GeoResult, type ImageResult } from '../api';
import { attachmentUrl } from '../web/attachments';
import { regionAt } from '../utils/states';
import { isPdf, pdfThumb } from '../utils/pdfThumb';
import { COMMON_CURRENCIES, currencyName, currencySymbol } from '../utils/currency';

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 520,
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width }} role="dialog" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn ghost" onClick={onClose} title="Fechar">
            <X size={18} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    // div (e não label): um label com vários botões dentro repassa o clique ao primeiro deles
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Campo numérico opcional (vazio = undefined) */
export function NumberInput({
  value,
  onChange,
  placeholder,
  step = 'any',
  min,
}: {
  value: number | undefined;
  onChange(v: number | undefined): void;
  placeholder?: string;
  step?: string;
  min?: number;
}) {
  const [txt, setTxt] = useState(value === undefined ? '' : String(value));
  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      value={txt}
      placeholder={placeholder}
      onChange={(e) => {
        setTxt(e.target.value);
        const n = parseFloat(e.target.value.replace(',', '.'));
        onChange(Number.isFinite(n) ? n : undefined);
      }}
    />
  );
}

export interface CityPick {
  name: string;
  country: string;
  lat: number;
  lon: number;
  placeId?: string;
  /** estado/província, só para exibir */
  region?: string;
}

/** Busca entre lugares já cadastrados e a lista de cidades conhecidas */
export function CitySearch({
  places,
  onPick,
  placeholder = 'Buscar cidade…',
  autoFocus,
  initial = '',
}: {
  places: Place[];
  onPick(c: CityPick): void;
  placeholder?: string;
  autoFocus?: boolean;
  initial?: string;
}) {
  const [q, setQ] = useState(initial);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const [online, setOnline] = useState<{ q: string; items: GeoResult[] } | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const boxRef = useRef<HTMLDivElement>(null);
  const latest = useRef('');

  // Busca online (OpenStreetMap) com atraso, para não disparar a cada tecla
  useEffect(() => {
    const term = q.trim();
    latest.current = term;
    if (!open || term.length < 3 || term === initial) {
      setStatus('idle');
      return;
    }
    setStatus('loading');
    const t = setTimeout(async () => {
      try {
        const items = await storage.searchPlaces(term);
        if (latest.current !== term) return;
        setOnline({ q: term, items });
        setStatus('idle');
      } catch {
        if (latest.current === term) setStatus('error');
      }
    }, 450);
    return () => clearTimeout(t);
  }, [q, open, initial]);

  const local = useMemo(() => {
    const n = normalize(q);
    if (!n) return [];
    const mine: CityPick[] = places
      .filter((p) => normalize(p.name).includes(n) || normalize(p.country).includes(n))
      .map((p) => ({ name: p.name, country: p.country, lat: p.lat, lon: p.lon, placeId: p.id, region: p.region }));
    const known = new Set(mine.map((m) => normalize(m.name)));
    const others: CityPick[] = CITIES.filter(
      ([name, country]) => !known.has(normalize(name)) && (normalize(name).includes(n) || normalize(country).startsWith(n)),
    ).map(([name, country, lat, lon]) => ({ name, country, lat, lon }));
    const starts = (c: CityPick) => (normalize(c.name).startsWith(n) ? 0 : 1);
    return [...mine.sort((a, b) => starts(a) - starts(b)), ...others.sort((a, b) => starts(a) - starts(b))]
      .slice(0, 6)
      .map((c) => (c.region ? c : { ...c, region: regionAt(c.lon, c.lat)?.name }));
  }, [q, places]);

  // Resultados online que não repetem os locais (mesmo nome a menos de ~30 km)
  const remote: CityPick[] = useMemo(() => {
    if (!online || normalize(online.q) !== normalize(q)) return [];
    const near = (a: CityPick, b: GeoResult) =>
      normalize(a.name) === normalize(b.name) && Math.abs(a.lat - b.lat) < 0.3 && Math.abs(a.lon - b.lon) < 0.3;
    const seen: GeoResult[] = [];
    return online.items
      .filter((r) => !local.some((l) => near(l, r)))
      .filter((r) => {
        const dup = seen.some((s) => normalize(s.name) === normalize(r.name) && normalize(s.region) === normalize(r.region));
        seen.push(r);
        return !dup;
      })
      .slice(0, 6)
      .map((r) => ({ name: r.name, country: r.country, lat: r.lat, lon: r.lon, region: r.region }));
  }, [online, q, local]);

  const results = [...local, ...remote];

  useEffect(() => {
    const close = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = (c: CityPick) => {
    setQ(c.name);
    setOpen(false);
    onPick(c);
  };

  return (
    <div className="city-search" ref={boxRef}>
      <input
        value={q}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setIdx(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!results.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setIdx((i) => Math.min(results.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIdx((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (results[idx]) pick(results[idx]);
          }
        }}
      />
      {open && q.trim() && (results.length > 0 || status !== 'idle' || q.trim().length >= 3) && (
        <ul className="city-results">
          {results.map((c, i) => (
            <li
              key={`${c.name}|${c.lat}|${c.lon}`}
              className={i === idx ? 'active' : ''}
              onMouseEnter={() => setIdx(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
            >
              <span>{c.name}</span>
              <small>
                {[c.region, c.country].filter(Boolean).join(' · ')}
                {c.placeId ? ' · no seu atlas' : ''}
              </small>
            </li>
          ))}
          {status === 'loading' && <li className="status">Buscando no mapa-múndi…</li>}
          {status === 'error' && <li className="status">Sem conexão: mostrando só as cidades conhecidas</li>}
          {status === 'idle' && results.length === 0 && q.trim().length >= 3 && (
            <li className="status">Nenhum lugar encontrado</li>
          )}
        </ul>
      )}
    </div>
  );
}

export function Avatars({ people, size = 34 }: { people: { id: string; name: string; color: string }[]; size?: number }) {
  return (
    <div className="avatars">
      {people.map((p) => (
        <span
          key={p.id}
          className="avatar"
          title={p.name}
          style={{ background: p.color, width: size, height: size, fontSize: size * 0.42 }}
        >
          {p.name.trim().charAt(0).toUpperCase() || '?'}
        </span>
      ))}
    </div>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress">
      <div className="progress-bar" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

/** Lista de moedas; `long` mostra o nome por extenso */
export function CurrencySelect({ value, onChange, long }: { value: string; onChange(code: string): void; long?: boolean }) {
  const codes = COMMON_CURRENCIES.includes(value) ? COMMON_CURRENCIES : [value, ...COMMON_CURRENCIES];
  const short = (c: string) => {
    const sym = currencySymbol(c);
    return sym === c ? c : `${c} ${sym}`;
  };
  return (
    <select className="currency-select" value={value} onChange={(e) => onChange(e.target.value)} title={currencyName(value)}>
      {codes.map((c) => (
        <option key={c} value={c}>
          {long ? `${currencyName(c)} (${currencySymbol(c)})` : short(c)}
        </option>
      ))}
    </select>
  );
}

/** Valor + moeda */
export function MoneyInput({
  amount,
  currency,
  onChange,
}: {
  amount: number | undefined;
  currency: string;
  onChange(amount: number | undefined, currency: string): void;
}) {
  return (
    <div className="money-input">
      <NumberInput value={amount} min={0} onChange={(v) => onChange(v, currency)} />
      <CurrencySelect value={currency} onChange={(c) => onChange(amount, c)} />
    </div>
  );
}

/** Lista de comprovantes de uma reserva: anexar, abrir e remover */
export function AttachmentList({
  items,
  onChange,
  label = 'Comprovantes',
}: {
  items: Attachment[];
  onChange(items: Attachment[]): void;
  label?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  if (!canAttach) return null;

  const add = async () => {
    setError(null);
    try {
      const picked = (await storage.pickAttachments?.()) ?? [];
      if (picked.length) onChange([...items, ...picked]);
    } catch (e) {
      setError('Não foi possível anexar: ' + String(e));
    }
  };
  const open = async (a: Attachment) => {
    const res = await storage.openAttachment?.(a.file);
    setError(res ? `Não foi possível abrir ${a.name}: ${res}` : null);
  };

  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {items.length > 0 && (
        <ul className="attachments">
          {items.map((a) => (
            <li key={a.id}>
              <button className="attach-thumb" title={`Abrir ${a.name}`} onClick={() => open(a)}>
                <AttachmentThumb a={a} />
              </button>
              <button className="link-btn attach-name" title="Abrir" onClick={() => open(a)}>
                {a.name}
              </button>
              <button
                className="icon-btn ghost tiny"
                title="Remover anexo"
                onClick={() => onChange(items.filter((x) => x.id !== a.id))}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="link-btn attach-add" onClick={add}>
        <Paperclip size={14} /> Anexar PDF ou imagem
      </button>
      {error && <span className="field-hint error-text">{error}</span>}
    </div>
  );
}

/** Miniatura de um anexo: 1ª página do PDF ou a própria imagem */
export function AttachmentThumb({ a }: { a: Attachment }) {
  const pdf = isPdf(a.file);
  const [src, setSrc] = useState<string | null | undefined>(pdf ? undefined : imageUrl(a));
  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    pdfThumb(a.file).then((s) => alive && setSrc(s));
    return () => {
      alive = false;
    };
  }, [a.file, pdf]);
  if (src) return <img src={src} alt="" onError={() => setSrc(null)} />;
  return <span className="attach-icon">{src === undefined ? <Loader2 size={16} className="spin" /> : <FileText size={18} />}</span>;
}

/** Abre um anexo direto (usado na aba Reservas) */
export async function openAttachment(a: Attachment): Promise<string> {
  return (await storage.openAttachment?.(a.file)) ?? 'indisponível';
}

/** Endereço interno que o app usa para mostrar imagens anexadas */
export const imageUrl = (a: Attachment) => (isDesktop ? `anexo://${a.file}` : attachmentUrl(a.file) ?? '');

/** Imagem opcional de uma atividade: escolher, ver, trocar e remover */
export function ImagePicker({
  image,
  onChange,
  query,
  fallback,
  autoSuggest,
}: {
  image?: Attachment;
  onChange(img: Attachment | undefined): void;
  /** texto para buscar imagens na internet (ex.: "Tower Bridge Londres") */
  query?: string;
  /** busca alternativa se a principal trouxer pouco (ex.: só "Tower Bridge") */
  fallback?: string;
  /** buscar sozinho enquanto a pessoa digita */
  autoSuggest?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  if (!canAttach) return null;
  const canSearch = !!storage.searchImages && (query?.trim().length ?? 0) >= 3;
  const showSuggestions = !image && canSearch && !dismissed && (autoSuggest || manual);

  const pick = async () => {
    setError(null);
    try {
      const [img] = (await storage.pickAttachments?.('image')) ?? [];
      if (img) onChange(img);
    } catch (e) {
      setError('Não foi possível carregar a imagem: ' + String(e));
    }
  };

  return (
    <div className="field">
      <span className="field-label">Imagem (opcional)</span>
      {image ? (
        <div className="image-picker">
          <button className="image-preview" title="Abrir em tamanho real" onClick={() => openAttachment(image)}>
            <img src={imageUrl(image)} alt={image.name} />
          </button>
          <div className="image-actions">
            <small className="muted">{image.name}</small>
            <button className="link-btn" onClick={pick}>
              Trocar
            </button>
            <button className="link-btn danger-link" onClick={() => onChange(undefined)}>
              Remover
            </button>
          </div>
        </div>
      ) : (
        <div className="row gap">
          <button className="link-btn attach-add" onClick={pick}>
            <ImagePlus size={15} /> Do computador
          </button>
          {storage.searchImages && !showSuggestions && (
            <button
              className="link-btn attach-add"
              disabled={!canSearch}
              title={canSearch ? undefined : 'Escreva o nome da atividade primeiro'}
              onClick={() => {
                setManual(true);
                setDismissed(false);
              }}
            >
              <Globe2 size={15} /> Buscar na internet
            </button>
          )}
        </div>
      )}
      {showSuggestions && (
        <ImageSuggestions
          query={query!.trim()}
          fallback={fallback?.trim()}
          delay={manual ? 0 : 900}
          onPick={onChange}
          onDismiss={() => {
            setDismissed(true);
            setManual(false);
          }}
        />
      )}
      {error && <span className="field-hint error-text">{error}</span>}
    </div>
  );
}

/** Sugestões de imagem do Wikimedia Commons para escolher uma */
function ImageSuggestions({
  query,
  fallback,
  delay,
  onPick,
  onDismiss,
}: {
  query: string;
  fallback?: string;
  delay: number;
  onPick(img: Attachment): void;
  onDismiss(): void;
}) {
  const [state, setState] = useState<{ q: string; items: ImageResult[] } | null>(null);
  const [status, setStatus] = useState<'loading' | 'idle' | 'error'>('loading');
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    const t = setTimeout(async () => {
      try {
        const items = (await storage.searchImages?.(query, fallback)) ?? [];
        if (alive) {
          setState({ q: query, items });
          setStatus('idle');
        }
      } catch {
        if (alive) setStatus('error');
      }
    }, delay);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query, fallback, delay]);

  const choose = async (r: ImageResult) => {
    setDownloading(r.full);
    setError(null);
    try {
      const att = await storage.downloadImage!(r.full, r.title);
      onPick(att);
    } catch (e) {
      setError('Não foi possível baixar a imagem: ' + String(e).replace(/^Error: /, ''));
    } finally {
      setDownloading(null);
    }
  };

  const items = state?.q === query ? state.items : [];
  return (
    <div className="img-suggest">
      <div className="img-suggest-head">
        <span>
          {status === 'loading' ? (
            <>
              <Loader2 size={14} className="spin" /> Buscando imagens de “{query}”…
            </>
          ) : status === 'error' ? (
            'Sem conexão para buscar imagens.'
          ) : items.length ? (
            'Quer usar uma destas imagens?'
          ) : (
            `Nenhuma imagem encontrada para “${query}”.`
          )}
        </span>
        <button className="link-btn muted" onClick={onDismiss}>
          Agora não
        </button>
      </div>
      {items.length > 0 && (
        <div className="img-grid">
          {items.map((r) => (
            <button
              key={r.full}
              className={'img-tile' + (downloading === r.full ? ' busy' : '')}
              disabled={!!downloading}
              title={[r.title, r.author && `por ${r.author}`, r.license].filter(Boolean).join(' · ')}
              onClick={() => choose(r)}
            >
              <img src={r.thumb} alt={r.title} loading="lazy" />
              {downloading === r.full && (
                <span className="img-tile-busy">
                  <Loader2 size={18} className="spin" />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      <span className="field-hint">Imagens do Wikimedia Commons, com licença livre. Passe o mouse para ver autor e licença.</span>
      {error && <span className="field-hint error-text">{error}</span>}
    </div>
  );
}
