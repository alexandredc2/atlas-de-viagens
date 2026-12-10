import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Versão de celular (npm run build:ios → dist-ios/): app web instalável no iPhone
 * ("Adicionar à Tela de Início" no Safari), com ícone, tela cheia e funcionando offline.
 */
function iosApp(): Plugin {
  return {
    name: 'atlas-ios',
    transformIndexHtml(html) {
      return html
        .replace(
          '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
          '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
        )
        .replace(
          '</head>',
          [
            '<link rel="manifest" href="./manifest.webmanifest" />',
            '<link rel="apple-touch-icon" href="./icon-180.png" />',
            '<meta name="apple-mobile-web-app-capable" content="yes" />',
            '<meta name="mobile-web-app-capable" content="yes" />',
            '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
            '<meta name="apple-mobile-web-app-title" content="Atlas" />',
            '<meta name="theme-color" content="#0c1426" />',
            '<meta name="format-detection" content="telephone=no" />',
            '</head>',
          ].join('\n    '),
        );
    },
    generateBundle(_opts, bundle) {
      // tudo que o build gerou + os arquivos de public-ios entra no cache do service worker
      const files = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
      for (const name of Object.keys(bundle)) if (name !== 'index.html') files.push('./' + name);
      const version = createHash('sha1').update(files.sort().join('|')).digest('hex').slice(0, 10);
      const sw = readFileSync('scripts/sw-template.js', 'utf-8')
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(files, null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
    },
  };
}

// base './' para o build carregar via file:// dentro do Electron (e em qualquer subpasta, no celular)
export default defineConfig(({ mode }) => {
  const ios = mode === 'ios';
  return {
    base: './',
    plugins: [react(), ...(ios ? [iosApp()] : [])],
    publicDir: ios ? 'public-ios' : 'public',
    server: { port: 5173, strictPort: true },
    build: { outDir: ios ? 'dist-ios' : 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  };
});
