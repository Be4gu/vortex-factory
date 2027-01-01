// Brutos de mentira para las pruebas del separador y del guion: medidas como las de servidor/planos.py, sin vídeos ni OpenCV, y transcripciones guardadas.
const fs = require('node:fs');
const path = require('node:path');
const B = require('../../servidor/brutos.cjs'), T = require('../../servidor/transcripciones.cjs'), WH = require('../../servidor/whisper.cjs');

/** partes: [[segundos, 'cara' | 'fijo' | 'andando' | 'paneo' | 'perdido']] -> las medidas de un clip, cada 0,5 s */
function medidas(partes) {
  const m = { t: [], cara: [], mov: [], esc: [], nit: [], luz: [], min: [] }; let t = 0;
  for (const [seg, k] of partes) for (const fin = t + seg; t < fin - 1e-6; t += .5) {
    if (m.t.length % 4 === 0) m.min.push(m.t.length);
    m.t.push(t); m.cara.push(k === 'cara' ? .3 : 0); m.nit.push(100); m.luz.push(120);
    m.mov.push(k === 'paneo' ? .2 : k === 'perdido' ? null : .01); m.esc.push(k === 'andando' ? .09 : k === 'perdido' ? null : .005);
  }
  return { ...m, dur: t };
}
/** una frase «hola que tal» dicha desde `t`, a 0,3 s por palabra */
const frase = (t, texto) => { const palabras = texto.split(' ').map((w, i) => ({ texto: w, desde: +(t + i * .3).toFixed(2), hasta: +(t + i * .3 + .26).toFixed(2) })); return { desde: t, hasta: palabras[palabras.length - 1].hasta, texto, palabras }; };
/** crea la carpeta de brutos, su ficha ya medida y las transcripciones. clips: [{ nombre, partes, frases?: [[t, texto]] (sin «frases»: sin transcribir) }] -> { id, dir } */
function crear(app, dir, clips) {
  fs.mkdirSync(dir, { recursive: true });
  const { id, nombre } = B.fichaDe(dir), lista = clips.map(c => {
    const file = path.join(dir, c.nombre); if (!fs.existsSync(file)) fs.writeFileSync(file, 'VIDEO ' + c.nombre);
    const st = fs.statSync(file), m = medidas(c.partes);
    if (c.frases) {
      const i = T.identidad(file), version = WH.VERSION || 1;
      T.guardar(T.dirDe(app), i, T.clave(i, { version, idioma: 'es', modelo: 'large-v3' }), { idioma: 'es', modelo: 'large-v3', duracion: m.dur, desde: 0, frases: c.frases.map(([t, x]) => frase(t, x)), voz: c.frases.map(([t, x]) => { const f = frase(t, x); return [f.desde, f.hasta]; }) }, { version });
    }
    return { nombre: c.nombre, tam: st.size, mtime: Math.round(st.mtimeMs), w: 2688, h: 1520, fps: 29.97, audio: true, ...m };
  });
  B.escribir(path.join(B.dirDe(app, id), 'medidas.json'), { version: B.VERSION, nombre, carpeta: path.resolve(dir), fecha: new Date().toISOString(), clips: lista });
  return { id, dir };
}
const RUTA = [
  { nombre: 'VID_20261103_100000_101.mp4', partes: [[16, 'cara'], [10, 'fijo']], frases: [[1, 'Buenas a todos hoy vamos a la laguna.'], [6, 'No sé si voy a poder llegar arriba.'], [11, 'No sé si voy a poder llegar arriba hoy.']] },
  { nombre: 'VID_20261103_110000_102.mp4', partes: [[12, 'andando'], [8, 'paneo']], frases: [] },
  { nombre: 'VID_20261103_120000_103.mp4', partes: [[30, 'fijo']], frases: [[1, 'Ahí está la laguna por fin hemos llegado.'], [8, 'Me dice tu padre que mires el whatsapp.'], [14, 'Aquí se ve todo helado y no lleva nadie crampones.']] },
];
module.exports = { medidas, frase, crear, RUTA };
