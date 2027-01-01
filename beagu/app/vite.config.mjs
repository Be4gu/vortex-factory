// Dos compilaciones:
// - `vite build`               → dist/          (la que sirve servidor.ps1 desde el icono del escritorio)
// - `vite build --mode claude` → dist-claude/   (un único index.html con JS y CSS dentro, para claude.ai)
// Los recursos estáticos (bg/, fonts/, fonts.css, jszip.min.js, iconos) están en public/ y se copian tal cual.
import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** en desarrollo, ajustes.js con los ajustes de quien usa la app, como hace servidor.mjs */
const ajustes = { name: 'ajustes', configureServer(s) { const { paraLaPagina } = createRequire(import.meta.url)('./servidor/ajustes.cjs'); s.middlewares.use((q, r, sigue) => { if (!/^\/ajustes\.js(\?|$)/.test(q.url || '')) return sigue(); r.setHeader('Content-Type', 'text/javascript; charset=utf-8'); r.setHeader('Cache-Control', 'no-store'); r.end(paraLaPagina()); }); } };

export default defineConfig(({ mode }) => {
  const comun = {
    plugins: [ajustes], base: './', server: { host: '127.0.0.1', port: 47620, strictPort: true },
    // componentes de interfaz en .jsx con Preact (sin plugin: esbuild ya entiende JSX)
    esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  };
  if (mode === 'claude') {
    return { ...comun, plugins: [viteSingleFile()], build: { outDir: 'dist-claude', emptyOutDir: true, copyPublicDir: false } };
  }
  // vista.html: vista previa que usa el conector de Claude (ver_escena); solo en dist/, no en claude.ai
  return { ...comun, build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { input: { main: 'index.html', vista: 'vista.html' } } } };
});
