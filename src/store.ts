import { create } from 'zustand';
import { produce, type Draft } from 'immer';
import type { AppData } from './types';
import { seedData } from './seed';
import { fillRegions, isDesktop, storage, usedAttachments, validateData } from './api';
import { loadAttachments } from './web/attachments';

export type View =
  | { name: 'atlas' }
  | { name: 'trips' }
  | { name: 'trip'; tripId: string; stopId?: string }
  | { name: 'places' }
  | { name: 'stats' }
  | { name: 'settings' };

interface Store {
  data: AppData;
  loaded: boolean;
  saveError: string | null;
  view: View;
  selectedPlaceId: string | null;
  selectedStateKey: string | null;
  setView(v: View): void;
  selectPlace(id: string | null): void;
  selectState(key: string | null): void;
  update(recipe: (d: Draft<AppData>) => void): void;
  replaceData(d: AppData): void;
  load(): Promise<void>;
}

export const useStore = create<Store>((set, get) => ({
  data: fillRegions(seedData()),
  loaded: false,
  saveError: null,
  view: { name: 'atlas' },
  selectedPlaceId: 'p-amsterda',
  setView: (view) => set({ view }),
  selectedStateKey: null,
  selectPlace: (selectedPlaceId) => set({ selectedPlaceId, selectedStateKey: null }),
  selectState: (selectedStateKey) => set({ selectedStateKey, selectedPlaceId: null }),
  update: (recipe) => set({ data: produce(get().data, recipe) }),
  replaceData: (data) => set({ data: fillRegions(data), selectedPlaceId: null, selectedStateKey: null, view: { name: 'atlas' } }),
  load: async () => {
    try {
      // versão de celular: anexos guardados no aparelho viram endereços prontos antes da 1ª tela
      if (!isDesktop) await loadAttachments();
      const txt = await storage.load();
      const parsed = txt ? validateData(JSON.parse(txt)) : null;
      if (parsed) {
        // só com dados carregados do arquivo: aí um anexo sem reserva é mesmo sobra
        storage.gcAttachments?.(usedAttachments(parsed)).catch(() => {});
        const sel = get().selectedPlaceId;
        set({ data: parsed, selectedPlaceId: parsed.places.some((p) => p.id === sel) ? sel : null });
      }
    } catch (e) {
      console.error('Falha ao carregar dados', e);
    }
    set({ loaded: true });
  },
}));

// Salvamento automático, com um pequeno atraso para agrupar edições seguidas
let timer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((state, prev) => {
  if (!state.loaded || state.data === prev.data) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      await storage.save(JSON.stringify(useStore.getState().data, null, 2));
      if (useStore.getState().saveError) useStore.setState({ saveError: null });
    } catch (e) {
      useStore.setState({ saveError: String(e) });
    }
  }, 400);
});
