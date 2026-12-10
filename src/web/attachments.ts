/*
 * Anexos fora do Electron (versão de celular): os arquivos ficam no IndexedDB do navegador.
 * Na abertura do app todos viram endereços blob: para as imagens aparecerem na hora.
 */

const DB = 'atlas-viagens';
const STORE = 'anexos';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};
const mimeOf = (file: string) => MIME[file.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** arquivo → endereço blob: (preenchido em loadAttachments) */
const urls = new Map<string, string>();

export async function loadAttachments(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readonly');
      const req = t.objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        const old = urls.get(String(c.key));
        if (old) URL.revokeObjectURL(old);
        urls.set(String(c.key), URL.createObjectURL(c.value as Blob));
        c.continue();
      };
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  } catch (e) {
    console.warn('Não foi possível ler os anexos guardados', e);
  }
}

export const attachmentUrl = (file: string) => urls.get(file);

export async function readAttachmentBytes(file: string): Promise<Uint8Array | null> {
  const blob = await tx<Blob>('readonly', (s) => s.get(file)).catch(() => undefined);
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** Troca todos os anexos pelos do pacote (base64 por nome de arquivo) */
export async function replaceAttachments(files: Record<string, string>): Promise<number> {
  await tx('readwrite', (s) => s.clear());
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  let n = 0;
  for (const [file, b64] of Object.entries(files)) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: mimeOf(file) });
    await tx('readwrite', (s) => s.put(blob, file));
    urls.set(file, URL.createObjectURL(blob));
    n++;
  }
  return n;
}

/**
 * Abre o anexo no visualizador do próprio app (AttachmentViewer).
 * No app instalado do iPhone, abrir blob: em outra aba costuma dar tela branca.
 */
export const VIEW_EVENT = 'atlas:ver-anexo';
export async function openAttachmentWeb(file: string): Promise<string> {
  if (!urls.has(file)) return 'arquivo não encontrado neste aparelho';
  window.dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: file }));
  return '';
}
