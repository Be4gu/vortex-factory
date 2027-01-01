'use strict';
/* Precisión de unos subtítulos frente a la voz real (tramos [desde, hasta] de un detector de voz).
   Por cada tramo de voz (los huecos de menos de `pausa` s no cuentan como silencio):
     - inicio: la primera frase que lo toca debe empezar cuando empieza la voz (error = desde de la frase − principio del tramo; negativo = sale antes de oírse)
     - fin: la última frase que lo toca debe acabar cuando acaba (error = hasta de la frase − final del tramo; positivo = se queda de más)
   Y los segundos que algún subtítulo se ve en un silencio (fuera de la voz, salvo el `margen` de después de acabar la voz). */
function tramos(voz, pausa = .3) {
  const out = [];
  for (const [d, h] of voz) { const u = out[out.length - 1]; if (u && d - u[1] < pausa) u[1] = Math.max(u[1], h); else out.push([d, h]); }
  return out;
}
function medir(cues, voz, { pausa = .3, margen = .15 } = {}) {
  const R = tramos(voz, pausa), ini = [], fin = [], sinFrase = [];
  R.forEach(([d, h]) => {
    const tocan = cues.filter(c => c.hasta > d && c.desde < h);
    if (!tocan.length) { sinFrase.push([d, h]); return; }
    ini.push(tocan[0].desde - d); fin.push(tocan[tocan.length - 1].hasta - h);
  });
  let silencio = 0; const enSilencio = [];
  for (const c of cues) {
    let vis = 0;
    for (let a = 0; a <= R.length; a++) {
      const s = a ? R[a - 1][1] + margen : -Infinity, e = a < R.length ? R[a][0] : Infinity, x = Math.min(c.hasta, e) - Math.max(c.desde, s);
      if (x > .005) vis += x;
    }
    if (vis > .02) { silencio += vis; enSilencio.push([c.desde, c.hasta, Math.round(vis * 100) / 100]); }
  }
  const est = a => (a.length ? { n: a.length, media: Math.round(a.reduce((x, y) => x + Math.abs(y), 0) / a.length * 1000) / 1000, max: Math.round(Math.max(...a.map(Math.abs)) * 1000) / 1000, maxAntes: Math.round(Math.max(0, ...a.map(x => -x)) * 1000) / 1000, maxDespues: Math.round(Math.max(0, ...a) * 1000) / 1000 } : { n: 0, media: 0, max: 0, maxAntes: 0, maxDespues: 0 });
  return { tramos: R.length, sinFrase: sinFrase.length, inicio: est(ini), fin: est(fin), segundosEnSilencio: Math.round(silencio * 100) / 100, enSilencio };
}
module.exports = { medir, tramos };
