import type { AppData } from './types';

/** Dados iniciais, tirados dos mockups */
export function seedData(): AppData {
  return {
    version: 1,
    places: [
      { id: 'p-curitiba', name: 'Curitiba', country: 'Brasil', lat: -25.4284, lon: -49.2733, status: 'home', highlights: [], notes: '' },
      {
        id: 'p-amsterda',
        name: 'Amsterdã',
        country: 'Países Baixos',
        lat: 52.3676,
        lon: 4.9041,
        status: 'visited',
        highlights: ['Keukenhof', 'Casa de Anne Frank', 'Rijksmuseum', 'Zaanse Schans', 'Johan Cruijff ArenA'],
        notes: '',
      },
      { id: 'p-londres', name: 'Londres', country: 'Reino Unido', lat: 51.5072, lon: -0.1276, status: 'planned', highlights: [], notes: '' },
      { id: 'p-paris', name: 'Paris', country: 'França', lat: 48.8566, lon: 2.3522, status: 'planned', highlights: [], notes: '' },
      { id: 'p-interlaken', name: 'Interlaken', country: 'Suíça', lat: 46.6863, lon: 7.8632, status: 'planned', highlights: [], notes: '' },
      { id: 'p-roma', name: 'Roma', country: 'Itália', lat: 41.9028, lon: 12.4964, status: 'planned', highlights: [], notes: '' },
      { id: 'p-la', name: 'Los Angeles', country: 'EUA', lat: 34.0522, lon: -118.2437, status: 'planned', highlights: [], notes: '' },
      { id: 'p-sf', name: 'São Francisco', country: 'EUA', lat: 37.7749, lon: -122.4194, status: 'planned', highlights: [], notes: '' },
      { id: 'p-lv', name: 'Las Vegas', country: 'EUA', lat: 36.1699, lon: -115.1398, status: 'planned', highlights: [], notes: '' },
    ],
    trips: [
      {
        id: 't-europa-2027',
        name: 'Europa 2027',
        startDate: '2027-01-25',
        endDate: '2027-02-12',
        travelers: [
          { id: 'v-x', name: 'X', color: '#f5a524' },
          { id: 'v-r', name: 'R', color: '#4ea8f5' },
          { id: 'v-b', name: 'B', color: '#a78bfa', joinsAtStopId: 's-amsterda' },
        ],
        stops: [
          {
            id: 's-londres',
            placeId: 'p-londres',
            startDate: '2027-01-25',
            endDate: '2027-01-29',
            lodging: { name: 'Clink261 · King’s Cross' },
            activities: [],
          },
          { id: 's-amsterda', placeId: 'p-amsterda', startDate: '2027-01-29', endDate: '2027-01-31', activities: [] },
          { id: 's-paris', placeId: 'p-paris', startDate: '2027-01-31', endDate: '2027-02-04', activities: [] },
          { id: 's-interlaken', placeId: 'p-interlaken', startDate: '2027-02-04', endDate: '2027-02-07', activities: [] },
          { id: 's-roma', placeId: 'p-roma', startDate: '2027-02-07', endDate: '2027-02-12', activities: [] },
        ],
        checklist: [
          { id: 'c1', text: 'UK ETA (passaporte brasileiro)', done: false },
          { id: 'c2', text: 'Seguro viagem', done: false },
          { id: 'c3', text: 'Passagens entre cidades', done: false },
          { id: 'c4', text: 'Hospedagens de Amsterdã a Roma', done: false },
          { id: 'c5', text: 'Equipamento de esqui / passe Jungfrau', done: false },
        ],
        estimates: {},
        notes: '',
      },
      {
        id: 't-eua-2027',
        name: 'EUA 2027',
        startDate: '2027-01-17',
        endDate: '2027-01-30',
        travelers: [{ id: 'v-x2', name: 'X', color: '#f5a524' }],
        stops: [
          { id: 's-la', placeId: 'p-la', startDate: '2027-01-17', endDate: '2027-01-22', activities: [] },
          { id: 's-sf', placeId: 'p-sf', startDate: '2027-01-22', endDate: '2027-01-26', activities: [] },
          { id: 's-lv', placeId: 'p-lv', startDate: '2027-01-26', endDate: '2027-01-30', activities: [] },
        ],
        checklist: [],
        estimates: {},
        notes: '',
      },
    ],
  };
}

export function emptyData(): AppData {
  return { version: 1, places: [], trips: [] };
}
