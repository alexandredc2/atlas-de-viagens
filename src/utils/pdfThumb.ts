import { storage } from '../api';

/* Miniatura da primeira página de um PDF anexado, desenhada com pdf.js (sem internet). */

const cache = new Map<string, Promise<string | null>>();

export const isPdf = (file: string) => file.toLowerCase().endsWith('.pdf');

export function pdfThumb(file: string): Promise<string | null> {
  let p = cache.get(file);
  if (!p) {
    p = render(file).catch((e) => {
      console.warn('Miniatura do PDF falhou', file, e);
      return null;
    });
    cache.set(file, p);
  }
  return p;
}

async function render(file: string): Promise<string | null> {
  const bytes = await storage.readAttachment?.(file);
  if (!bytes) return null;
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  }
  const task = pdfjs.getDocument({ data: bytes });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 420 / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    task.destroy();
  }
}
