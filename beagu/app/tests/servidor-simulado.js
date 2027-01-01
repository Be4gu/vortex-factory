// Ayudas para probar la app con el servidor de Node simulado con page.route (sin ffmpeg, Whisper ni vídeos reales).
// El MP4 de prueba lo hace la propia página con el exportador de la app (el Chromium de Playwright no trae H.264).
const ESTADO = { servidor: 'beagu-node', version: 1, ffmpeg: true, whisper: { listo: false, motivo: 'no instalado' } };
const json = (route, obj, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });

/* un MP4 (VP9) de 2 s hecho en la página; devuelve sus bytes en base64 */
async function hacerMp4(page) {
  return page.evaluate(async () => {
    const E = await import('/src/services/export.js');
    const salida = [];
    E.setDownloads({ async save({ data }) { salida.push(data); return { status: 'saved' }; } });
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const c = cv.getContext('2d');
    await E.exportVideo({ canvas: cv, renderAt: t => { c.fillStyle = t < 1 ? '#e33' : '#3a3'; c.fillRect(0, 0, 320, 180); }, duration: 2, fps: 30, filename: 'fuente', onStatus: () => {}, onProgress: () => {}, audio: null });
    const buf = new Uint8Array(await new Blob([salida.pop()]).arrayBuffer()); let s = ''; for (const b of buf) s += String.fromCharCode(b);
    return btoa(s);
  });
}
const nuevaAnimacion = page => page.evaluate(async () => { const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Con servidor'); ed.T.setPlaying(false); });
/* simula el servidor: guarda lo que se sube en medios/ y lo sirve */
async function simularServidor(page, { estado = ESTADO, falloSubida = false } = {}) {
  const subidas = [], guardados = new Map();
  await page.route(/\/api\/estado$/, r => json(r, estado));
  await page.route(/\/api\/medios\?/, async r => {
    const q = new URL(r.request().url()).searchParams;
    subidas.push({ id: q.get('id'), nombre: q.get('nombre'), convertir: q.get('convertir'), bytes: r.request().postDataBuffer()?.length });
    if (falloSubida) return json(r, { error: 'disco lleno' }, 500);
    if (q.get('convertir') === 'no') { guardados.set(q.get('id'), r.request().postDataBuffer()); return json(r, { id: q.get('id'), archivo: `medios/${q.get('id')}.mp4`, bytes: 1, convertido: false }); }
    return json(r, { error: 'esta prueba solo sube sin convertir' }, 400);
  });
  let n = 0;
  await page.route(/\/api\/trabajos\//, r => {
    const id = [...guardados.keys()].pop();
    return json(r, ++n < 2 ? { id: 'x', estado: 'en curso', progreso: .5 } : { id: 'x', estado: 'listo', progreso: 1, resultado: { id, archivo: `medios/${id}.mp4`, convertido: true, dur: 2 } });
  });
  await page.route(/\/medios\/[^/]+\.mp4$/, r => {
    const id = new URL(r.request().url()).pathname.split('/').pop().replace('.mp4', '');
    const b = guardados.get(id); return b ? r.fulfill({ status: 200, contentType: 'video/mp4', body: b }) : r.fulfill({ status: 404, body: '' });
  });
  return { subidas, guardados };
}

module.exports = { ESTADO, json, hacerMp4, nuevaAnimacion, simularServidor };
