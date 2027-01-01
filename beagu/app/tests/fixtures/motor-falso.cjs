'use strict';
/* ffmpeg y Whisper de mentira para probar servidor.mjs sin programas ni vídeos reales (BEAGU_MOTOR_FALSO).
   Convierte "escribiendo" un archivo de texto y transcribe una frase fija. Un nombre con «falla» da error,
   y uno con «lento» tarda lo bastante para poder cancelarlo. */
const fs = require('node:fs');
const path = require('node:path');

const espera = ms => new Promise(r => setTimeout(r, ms));
async function pasos(entrada, { onProgreso = () => {}, signal = null } = {}) {
  const nombre = path.basename(entrada), n = nombre.includes('lento') ? 400 : 4;
  if (nombre.includes('falla')) throw new Error('ffmpeg ha fallado (prueba)');
  for (let i = 1; i <= n; i++) {
    if (signal && signal.aborted) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
    await espera(25); onProgreso(i / n);
  }
}

const ffmpeg = {
  disponible: () => !process.env.FALSO_SIN_FFMPEG,
  motivo: () => 'No encuentro ffmpeg (prueba).',
  sondear: async f => ({ dur: 4, video: { codec: 'hevc', w: /4k/.test(path.basename(f)) ? 3840 : 1920, h: /4k/.test(path.basename(f)) ? 2160 : 1080, hdr: false }, audio: { codec: 'aac' } }),
  async convertirAMp4(entrada, salida, o) { await pasos(entrada, o); fs.writeFileSync(salida, 'MP4 CONVERTIDO'); return { codificador: 'falso' }; },
  async convertirAM4a(entrada, salida, o) { await pasos(entrada, o); fs.writeFileSync(salida, 'M4A CONVERTIDO'); },
  async extraerWav(entrada, salida) { fs.writeFileSync(salida, 'WAV'); },
  // N.1: la onda de mentira; un nombre con «mudo» no tiene sonido y uno con "ilegible" falla al leerlo
  // N.4: un nombre con «4k» es de 3840×2160 (necesita copia ligera); el resto, de 1920×1080
  async crearProxy(entrada, salida, o) { await pasos(entrada, o); fs.writeFileSync(salida, 'MP4 LIGERO'); },
  async extraerAudio(entrada, salida) { fs.writeFileSync(salida, 'M4A SOLO AUDIO'); },
  async picos(entrada, o) {
    const n = path.basename(entrada);
    if (n.includes('mudo')) throw Object.assign(new Error('Ese archivo no tiene sonido.'), { sinAudio: true });
    await pasos(entrada, o); if (n.includes('ilegible')) throw new Error('ffmpeg no ha podido leer el sonido (prueba).');
    return { pps: 100, dur: 4, mn: Array.from({ length: 400 }, (_, i) => -Math.round(100 * Math.abs(Math.sin(i / 20)))), mx: Array.from({ length: 400 }, (_, i) => Math.round(100 * Math.abs(Math.sin(i / 20)))) };
  },
  // P.5: un nombre con «dual» tiene dos fuentes distintas en L y R; el resto, dos canales iguales
  async canales(f) { return path.basename(f).includes('dual') ? { canales: 2, rmsL: -20, rmsR: -31, difDb: 11, corr: .05, distintos: true, motivo: 'poca correlación entre canales' } : { canales: 2, rmsL: -20, rmsR: -20, difDb: 0, corr: 1, distintos: false, motivo: 'los dos canales son casi iguales' }; },
  async separarCanales(entrada, salidaL, salidaR, o) { await pasos(entrada, o); fs.writeFileSync(salidaL, 'M4A IZQUIERDO'); fs.writeFileSync(salidaR, 'M4A DERECHO'); },
};

const FRASES = [
  { desde: 0.5, hasta: 2.5, texto: 'Hola a todos, bienvenidos.', palabras: [{ texto: 'Hola', desde: 0.5, hasta: 0.9 }, { texto: 'a', desde: 0.9, hasta: 1.0 }, { texto: 'todos,', desde: 1.0, hasta: 1.5 }, { texto: 'bienvenidos.', desde: 1.6, hasta: 2.5 }] },
  { desde: 3.0, hasta: 4.4, texto: 'Hoy toca pierna', palabras: [{ texto: 'Hoy', desde: 3.0, hasta: 3.4 }, { texto: 'toca', desde: 3.5, hasta: 3.9 }, { texto: 'pierna', desde: 4.0, hasta: 4.4 }] },
];
const whisper = {
  // modelo: 'rapido' -> el turbo si FALSO_CON_TURBO; si no, el normal con el aviso de cómo instalarlo (como el Whisper de verdad)
  estado: modelo => (process.env.FALSO_SIN_WHISPER ? { listo: false, motivo: 'Falta el modelo de Whisper (prueba).' }
    : modelo === 'rapido' ? (process.env.FALSO_CON_TURBO ? { listo: true, modelo: 'large-v3-turbo', rapido: true, gpu: 'cpu' } : { listo: true, modelo: 'large-v3', rapido: false, aviso: 'No tienes el modelo rápido (turbo): se usa el normal. Para tenerlo, descarga ggml-large-v3-turbo.bin (prueba).', gpu: 'cpu' })
    : { listo: true, modelo: 'large-v3', gpu: 'cpu' }),
  async transcribir(archivo, { desde = 0, hasta = 0, idioma = 'es', modelo = '', onProgreso = () => {}, signal = null } = {}) {
    if (path.basename(archivo).includes('falla')) throw new Error('Whisper ha fallado (prueba).');
    const n = path.basename(archivo).includes('lento') ? 400 : path.basename(archivo).includes('pausa') ? 40 : 4;
    for (let i = 1; i <= n; i++) { if (signal && signal.aborted) throw Object.assign(new Error('Cancelado.'), { cancelado: true }); await espera(25); onProgreso(i / n, 'Transcribiendo con el procesador…'); }
    const off = desde || 0;
    const segmentos = FRASES.map(f => ({ desde: f.desde + off, hasta: f.hasta + off, texto: f.texto, palabras: f.palabras.map(w => ({ ...w, desde: w.desde + off, hasta: w.hasta + off })) }));
    return { idioma, modelo: modelo === 'rapido' && process.env.FALSO_CON_TURBO ? 'large-v3-turbo' : 'large-v3', dispositivo: 'CPU', segundosDeProceso: 1, duracion: hasta ? hasta - desde : 5, desde: off, segmentos, frases: segmentos };
  },
};

/* separador de brutos de mentira: cada vídeo, 10 s hablando a cámara y 10 s de paisaje quieto; sin transcribir */
const brutos = {
  async separar(app, dir, { onProgreso = () => {}, signal = null } = {}) {
    const F = require('../lib/brutos-falsos.cjs'), nombres = fs.readdirSync(dir).filter(f => /\.mp4$/i.test(f));
    if (nombres.some(n => n.includes('lento'))) for (let i = 0; i < 400; i++) { if (signal && signal.aborted) throw Object.assign(new Error('Cancelado.'), { cancelado: true }); await espera(25); }
    onProgreso(.5, 'Separando (prueba)'); await espera(50);
    const { id } = F.crear(app, dir, nombres.map(nombre => ({ nombre, partes: [[10, 'cara'], [10, 'fijo']] })));
    return { id, nombre: path.basename(dir), nuevos: nombres.length, clips: nombres.length, errores: [] };
  },
};

module.exports = { ffmpeg, whisper, brutos };
