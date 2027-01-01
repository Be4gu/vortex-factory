// Modelo: historial de deshacer/rehacer y valores por defecto de las capas.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test('historial: deshacer, rehacer, límite y estados repetidos', async ({ page }) => {
  await abrirApp(page);
  const r = await page.evaluate(() => {
    const h = new window.__CS.History(3), out = [];
    h.reset('a');
    out.push(h.canUndo, h.push('a'), h.push('b'), h.push('c'), h.canUndo);
    out.push(h.undo(), h.undo(), h.undo(), h.canRedo);
    out.push(h.redo(), h.push('x'), h.canRedo);
    h.push('y'); h.push('z'); // límite 3: se pierde lo más antiguo
    out.push(h.past.join(''));
    return out;
  });
  expect(r).toEqual([false, false, true, true, true, 'b', 'a', null, true, 'b', true, false, 'xyz']);
});

test('valores por defecto: estilo único por tipo de capa (editor y escenas de Claude)', async ({ page }) => {
  await abrirApp(page);
  const v = await page.evaluate(async () => {
    const d = await import('/src/model/defaults.js');
    const sinId = o => JSON.parse(JSON.stringify(o, (k, x) => (k === 'id' ? undefined : x)));
    const shapes = ['rect', 'circle', 'ring', 'arrow', 'curve', 'underline', 'burst', 'badge'];
    return sinId({
      editor: {
        baseThumb: d.editorDefaults.base(1280, 720, null), baseMotion: d.editorDefaults.base(1920, 1080, { start: 1, end: 6 }),
        text: d.editorDefaults.text(1.5), sticker: d.editorDefaults.sticker(1), image: d.editorDefaults.image('img', 400),
        shapes: Object.fromEntries(shapes.map(s => [s, d.editorDefaults.shape(s, 1)])),
      },
      miniatura: { tText: d.tText('A', 1, 2), tFrame: d.tFrame(1, 2, 3, 4, 'h'), tPhoto: d.tPhoto(1, 2, 3, 1.1, 'h'), tShape: d.tShape('rect', 1, 2, 3, 4), tSticker: d.tSticker(1, 2, 3), thumbDoc: d.thumbDoc([]) },
      motion: { mBase: d.mBase(1, {}), mText: d.mText(1, 'A', 1, 2), blank: d.motionBlankDoc() },
      escenas: d.SCENE_DEFAULTS,
    });
  });
  expect(JSON.stringify(v, null, 2)).toMatchSnapshot('valores-por-defecto.json');
});
