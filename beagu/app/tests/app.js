// Abre la app (servidor de desarrollo de Vite) y expone sus módulos en window.__CS
// importándolos desde la propia página: son las mismas instancias que usa la app.
const path = require('node:path');

const FIXTURES_INBOX = path.join(__dirname, 'fixtures', 'inbox');
const FIXTURES_BIBLIOTECA = path.join(__dirname, 'fixtures', 'biblioteca');

async function abrirApp(page, modulo = 'miniaturas', { inbox = false, biblioteca = false, query = '' } = {}) {
  // por defecto la bandeja inbox/ y la biblioteca se bloquean para que las capturas sean estables
  // (aunque en el disco haya escenas o elementos reales); con { inbox: true } o { biblioteca: true }
  // se sirven las de tests/fixtures
  const servir = (activo, dir) => route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 204, body: '' }); // la lista de proyectos que publica la app
    if (!activo) return route.fulfill({ status: 404, body: '' });
    const file = path.basename(new URL(route.request().url()).pathname);
    return route.fulfill({ path: path.join(dir, file), contentType: 'application/json' });
  };
  await page.route('**/inbox/**', servir(inbox, FIXTURES_INBOX));
  await page.route('**/biblioteca/**', servir(biblioteca, FIXTURES_BIBLIOTECA));
  // fecha fija: los nombres de archivo automáticos llevan el mes (AAAA-MM) y saldrían en las capturas
  await page.clock.setFixedTime(new Date('2026-10-25T12:00:00'));
  await page.goto(`index.html${query}#${modulo}`); // query: p. ej. ?webcodecs=no
  await page.evaluate(async () => {
    const [app, base, bg, fonts, exp, tplMig, tplDef, thumbs, motion, scene, defaults, render, history, tplEng] = await Promise.all([
      '/src/app.js', '/src/core/base.js', '/src/engine/backgrounds.js', '/src/engine/fonts.js', '/src/services/export.js',
      '/src/model/tpl-migration.js', '/src/model/tpl-defaults.js', '/src/model/thumb-templates.js', '/src/model/motion-elements.js', '/src/model/scene.js',
      '/src/model/defaults.js', '/src/engine/render-scene.js', '/src/model/history.js', '/src/engine/templates.js',
    ].map(u => import(u)));
    window.__CS = {
      renderScene: render.renderScene, History: history.History, editorDefaults: defaults.editorDefaults,
      W: base.W, H: base.H, TW: defaults.TW, TH: defaults.TH, BG_LIST: bg.BG_LIST, drawBackground: bg.drawBackground,
      TPL: null, TPL_DEFAULTS: tplDef.TPL_DEFAULTS, MODS: app.MODS, THUMB_TEMPLATES: thumbs.THUMB_TEMPLATES,
      migrateTemplates: tplMig.migrateTemplates, MOTION_TEMPLATES: tplMig.MOTION_TEMPLATES,
      renderFases: tplEng.renderFases, renderTabla: tplEng.renderTabla,
      motionExample: motion.motionExample, normalizeScene: scene.normalizeScene, fontsReady: fonts.fontsReady, loadJSZip: exp.loadJSZip,
      get ACTIVE() { return app.ACTIVE; },
    };
  });
  await page.waitForFunction(() => {
    const cs = window.__CS;
    return cs && cs.MODS.miniaturas && cs.MODS.miniaturas.doc && cs.MODS.motion && cs.MODS.motion.doc;
  });
  await page.evaluate(() => window.__CS.fontsReady);
  await page.evaluate(() => document.fonts.ready);
}

/* Ejecuta `cuerpo` (texto de una función (ctx, cs) => void) sobre un canvas nuevo y devuelve el PNG. */
async function pintar(page, { ancho, alto, escala, cuerpo, args = {} }) {
  const dataUrl = await page.evaluate(({ ancho, alto, escala, cuerpo, args }) => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(ancho * escala); cv.height = Math.round(alto * escala);
    const ctx = cv.getContext('2d');
    ctx.scale(escala, escala);
    // eslint-disable-next-line no-new-func
    new Function('ctx', 'cs', 'args', cuerpo)(ctx, window.__CS, args);
    return cv.toDataURL('image/png');
  }, { ancho, alto, escala, cuerpo, args });
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

/* Detiene la reproducción de los módulos con tiempo y fija un instante, para capturas estables. */
async function congelar(page, t = 2) {
  await page.evaluate(t => {
    const { MODS } = window.__CS;
    for (const m of [MODS.plantillas, MODS.motion].filter(Boolean)) { m.T.setPlaying(false); m.T.t = t; }
    MODS.miniaturas.dirty = true;
  }, t);
  // dejar que el bucle pinte varios fotogramas con el tiempo ya fijado
  await page.evaluate(() => new Promise(r => { let n = 0; const f = () => (++n < 5 ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); }));
}

module.exports = { abrirApp, pintar, congelar };
