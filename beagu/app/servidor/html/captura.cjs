'use strict';
/* Abre un HTML en un navegador sin ventana (Playwright con el Brave/Chrome/Edge del ordenador, o el Chromium de Playwright) con reloj controlado,
   lo recorre instante a instante y devuelve las muestras para traducirlas (traducir.cjs) o para pintar la referencia (comparar.cjs).
   Sin red: las tipografías son las de la app (dist/fonts.css) y las de Google Fonts del HTML se quitan. */
const fs = require('node:fs');
const path = require('node:path');

const RAIZ_APP = path.resolve(__dirname, '..', '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const ASPECTOS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };

function playwright() {
  try { return require('playwright-core'); }
  catch (e) { throw new Error('Falta playwright-core en la carpeta de la app (npm install en la carpeta app): lo usan importar_html y comparar_con_html.'); }
}
function dirFuentes(raiz = RAIZ_APP) {
  for (const d of [path.join(raiz, 'dist'), path.join(raiz, 'public')]) if (fs.existsSync(path.join(d, 'fonts.css'))) return d;
  return null;
}
async function lanzar(navegador) {
  const { chromium } = playwright();
  const args = ['--disable-gpu', '--force-color-profile=srgb', '--disable-features=PaintHolding'];
  const intentos = [...(Array.isArray(navegador) ? navegador : navegador ? [navegador] : []), null];
  let ultimo;
  for (const exe of intentos) {
    try { return await chromium.launch({ headless: true, args, ...(exe ? { executablePath: exe } : {}) }); } catch (e) { ultimo = e; }
  }
  throw new Error('No he podido abrir ningún navegador (Brave, Chrome, Edge o el Chromium de Playwright): ' + String(ultimo && ultimo.message).split('\n')[0]);
}
const leeTexto = f => fs.readFileSync(f, 'utf8');

/** prepara la página del HTML: sin red, con las tipografías de la app, reloj virtual y lector. Devuelve { browser, page, ancho, alto, raiz } */
async function abrirHtml(htmlRuta, o = {}) {
  const file = path.resolve(String(htmlRuta || '').replace(/^["']|["']$/g, ''));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`No existe el HTML «${file}».`);
  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(/<link[^>]+fonts\.(googleapis|gstatic)[^>]*>/gi, '');
  const fuentes = dirFuentes(o.raizApp);
  const extra = fuentes ? '<link rel="stylesheet" href="/__app/fonts.css">' : '';
  html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, extra + '</head>') : extra + html;
  const base = path.dirname(file);
  const browser = await lanzar(o.navegador);
  try {
    const abre = async (W, H) => {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
      await ctx.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.hostname !== 'beagu.local') return route.abort();
        const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
        let f = null;
        if (rel === 'pagina.html' || rel === '') return route.fulfill({ status: 200, contentType: MIME['.html'], body: html });
        if (rel.startsWith('__app/') && fuentes) f = path.join(fuentes, rel.slice(6));
        else f = path.join(base, rel);
        f = path.normalize(f);
        if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ status: 200, contentType: MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', body: fs.readFileSync(f) });
      });
      const page = await ctx.newPage();
      page.on('pageerror', e => (page.__errores || (page.__errores = [])).push(e.message));
      await page.addInitScript(`window.__SEMILLA=${o.semilla || 20261030};`);
      await page.addInitScript({ content: leeTexto(path.join(__dirname, 'reloj-pagina.js')) });
      await page.addInitScript({ content: leeTexto(path.join(__dirname, 'leer-pagina.js')) });
      await page.goto('http://beagu.local/pagina.html', { waitUntil: 'load' });
      return page;
    };
    // 1. con la ventana normal se averigua el formato del escenario
    let lienzo = ASPECTOS[o.lienzo] ? o.lienzo : null, page;
    if (!lienzo) {
      page = await abre(1920, 1080);
      const det = await page.evaluate(cfg => window.__detectar(cfg), { raiz: o.raiz || null });
      lienzo = det.aspecto; await page.context().close();
    }
    const [W, H] = ASPECTOS[lienzo];
    page = await abre(W, H);
    const cfg = { lienzo, raiz: o.raiz || null, ocultar: o.ocultar || ['.scenery'], fondo: o.fondo || '#00b140' };
    const info = await page.evaluate(c => window.__preparar(c), cfg);
    for (let i = 0; i < 3; i++) { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(40); }
    if (o.arranque) {
      // el HTML arranca solo (un setTimeout al cargar): se quita y se arranca a mano en t = 0
      await page.evaluate(js => { window.__vaciar(); window.__registra(0, 'blink'); (0, eval)(js); window.__registra(0); }, o.arranque);
    }
    await page.evaluate(() => { window.__registra(0); window.__avanzar(0); });
    return { browser, page, ancho: W, alto: H, lienzo, raiz: info.raiz };
  } catch (e) { await browser.close().catch(() => {}); throw e; }
}

/** recorre el HTML y devuelve las muestras. paso = segundos entre muestras (1/30 por defecto); maxT = tope de duración. */
async function capturar(htmlRuta, o = {}) {
  const h = await abrirHtml(htmlRuta, o);
  try {
    const paso = o.paso || 1 / 30, maxT = o.duracion || 30;
    const r = await h.page.evaluate(async ({ paso, maxT, fijo }) => {
      const out = []; let T = 0, vacias = 0;
      __avanzar(0); out.push(__leer(0));
      const sig = () => { const c = __cortes().find(t => t > T + 1e-6); return Math.min(__proximo(), c === undefined ? Infinity : c); };
      const fin = () => !fijo && __proximo() === Infinity && T >= __finAnimaciones() + .3;
      while (T < maxT && !fin()) {
        const ev = sig(), grid = T + paso;
        let t;
        if (ev < grid - 1e-6) { // justo antes del suceso (para ver el salto) y en el suceso
          if (ev - .0015 > T + 1e-6) { __avanzar(ev - .0015); out.push(__leer(ev - .0015)); }
          t = ev;
        } else t = grid;
        if (t <= T + 1e-6) t = T + 1e-4; T = t;
        __avanzar(T); out.push(__leer(T));
      }
      return { muestras: out, fin: T, cortado: !fijo && T >= maxT - 1e-6 };
    }, { paso, maxT, fijo: o.duracion || 0 });
    const [anims, cortes, aviso, errores, log, rnd] = await Promise.all([
      h.page.evaluate(() => window.__animaciones()), h.page.evaluate(() => window.__cortes()), h.page.evaluate(() => ({ raf: window.__aviso.raf, interval: window.__aviso.interval })),
      h.page.evaluate(() => window.__errores || []), h.page.evaluate(() => window.__log || []), h.page.evaluate(() => /Math\.random/.test(document.documentElement.outerHTML))]);
    // imágenes (las que existen)
    const ids = new Set(); for (const m of r.muestras) for (const d of m.d) if (d.st && d.st.img) ids.add(d.id);
    const imagenesDatos = {};
    for (const id of ids) { const im = await h.page.evaluate(i => window.__imagen(i), id); if (im) imagenesDatos[id] = im; }
    return { muestras: r.muestras, fin: r.fin, cortado: r.cortado, ancho: h.ancho, alto: h.alto, lienzo: h.lienzo, raiz: h.raiz, animaciones: anims, cortes, aviso, errores: [...errores, ...(h.page.__errores || [])], log, usaRandom: rnd, imagenesDatos };
  } finally { await h.browser.close().catch(() => {}); }
}

module.exports = { abrirHtml, capturar, lanzar, ASPECTOS, RAIZ_APP, dirFuentes };
