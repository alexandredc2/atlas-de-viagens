import { useEffect, useRef, useState } from 'react';
import { Loader2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { VIEW_EVENT, attachmentUrl, readAttachmentBytes } from './attachments';

/** Visualizador de anexos em tela cheia (imagens e PDFs, todas as páginas) — versão de celular */
export function AttachmentViewer() {
  const [file, setFile] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const on = (e: Event) => {
      setZoom(1);
      setFile((e as CustomEvent<string>).detail);
    };
    window.addEventListener(VIEW_EVENT, on);
    return () => window.removeEventListener(VIEW_EVENT, on);
  }, []);

  if (!file) return null;
  const pdf = file.toLowerCase().endsWith('.pdf');
  return (
    <div className="viewer" role="dialog">
      <header className="viewer-head">
        <button className="icon-btn ghost" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} disabled={zoom <= 1} title="Afastar">
          <ZoomOut size={19} />
        </button>
        <button className="icon-btn ghost" onClick={() => setZoom((z) => Math.min(4, z * 1.5))} disabled={zoom >= 4} title="Aproximar">
          <ZoomIn size={19} />
        </button>
        <span className="grow" />
        <button className="icon-btn ghost" onClick={() => setFile(null)} title="Fechar">
          <X size={22} />
        </button>
      </header>
      <div className="viewer-body">
        <div className="viewer-pages" style={{ width: `${zoom * 100}%` }}>
          {pdf ? <PdfPages file={file} /> : <img src={attachmentUrl(file)} alt="" />}
        </div>
      </div>
    </div>
  );
}

function PdfPages({ file }: { file: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'carregando' | 'ok' | 'erro'>('carregando');

  useEffect(() => {
    let alive = true;
    let destroy = () => {};
    (async () => {
      const bytes = await readAttachmentBytes(file);
      if (!bytes) throw new Error('sem arquivo');
      const pdfjs = await import('pdfjs-dist');
      if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      }
      const task = pdfjs.getDocument({ data: bytes });
      destroy = () => task.destroy();
      const doc = await task.promise;
      // resolução boa o bastante para aproximar 2x sem borrar
      const target = Math.min(2400, window.innerWidth * (window.devicePixelRatio || 2) * 2);
      for (let i = 1; i <= doc.numPages && alive; i++) {
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: target / base.width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvas, viewport }).promise;
        // vira imagem e libera o canvas: o Safari do iPhone tem pouca memória para canvas grandes
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
        canvas.width = canvas.height = 0;
        if (!alive || !blob) return;
        const img = document.createElement('img');
        img.src = URL.createObjectURL(blob);
        box.current?.appendChild(img);
        if (i === 1) setState('ok');
      }
    })().catch((e) => {
      console.warn('PDF não abriu', e);
      if (alive) setState('erro');
    });
    return () => {
      alive = false;
      destroy();
    };
  }, [file]);

  return (
    <>
      {state === 'carregando' && (
        <p className="viewer-status">
          <Loader2 size={18} className="spin" /> Abrindo PDF…
        </p>
      )}
      {state === 'erro' && <p className="viewer-status">Não foi possível abrir este PDF.</p>}
      <div ref={box} className="viewer-pdf" />
    </>
  );
}
