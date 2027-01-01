// Compila la página que pinta los rótulos (exportar.html) en la carpeta que le digan
import path from 'node:path';
import { build } from 'vite';

const AQUI = import.meta.dirname, APP = path.join(AQUI, '..', '..');
export const compila = carpeta => build({
  configFile: false, root: AQUI, base: './', logLevel: 'error', publicDir: false,
  resolve: { alias: { '@app': path.join(APP, 'src') } },
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  build: { outDir: carpeta, emptyOutDir: true, rollupOptions: { input: path.join(AQUI, 'exportar.html') } },
});
