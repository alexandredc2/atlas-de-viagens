# Atlas de Viagens

Planejador de viagens desktop (Windows): um globo com os lugares por onde você já passou e roteiros dia a dia.

## Como usar

```bash
npm install        # só na primeira vez
npm start          # gera o build e abre o app
npm run dev        # modo desenvolvimento (recarrega ao salvar o código)
npm run dist       # gera instalador e versão portátil em release/
```

Os dados ficam em `%APPDATA%\Atlas de Viagens\dados.json`, com backup automático em `dados.json.bak`.
Em **Configurações** dá pra exportar e importar backups.

## Estrutura

| Pasta | O que tem |
| --- | --- |
| `electron/` | Processo principal (janela e leitura/escrita do arquivo de dados) |
| `src/views/` | Telas: Atlas (globo), Viagens, Roteiro, Lugares, Configurações |
| `src/components/` | Globo, mapa de rota, formulários e peças de interface |
| `src/model.ts` | Regras: noites, progresso do planejamento, orçamento, sobreposição de datas |
| `src/types.ts` | Formato dos dados |
| `src/data/cities.ts` | Cidades para a busca ao marcar lugares |

Feito com Electron, React, TypeScript, Vite e d3-geo. O mapa-múndi vem do pacote `world-atlas`, então funciona offline.
