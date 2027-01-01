'use strict';
/* Los programas aparte que usa el servidor (ffmpeg y, en la H.2, Whisper), detrás de una interfaz pequeña.
   Las pruebas automáticas la sustituyen con BEAGU_MOTOR_FALSO (un módulo con la misma forma) para no depender
   de los programas ni de vídeos reales. */
const ff = require('./ffmpeg.cjs');
const canales = require('./canales.cjs');

const ffmpeg = {
  /** true si ffmpeg está instalado y funciona (se recuerda un rato: si se instala con el servidor abierto, lo coge solo) */
  disponible() {
    const ahora = Date.now();
    if (ffmpeg._ok === undefined || (!ffmpeg._ok && ahora - ffmpeg._cuando > 30000)) {
      ffmpeg._cuando = ahora;
      try { ff.findFfmpeg(); ffmpeg._ok = true; } catch (e) { ffmpeg._ok = false; ffmpeg._motivo = e.message; }
    }
    return ffmpeg._ok;
  },
  motivo() { return ffmpeg._motivo || ''; },
  ruta: () => ff.findFfmpeg().ffmpeg,
  sondear: ff.sondear,
  convertirAMp4: ff.convertirAMp4,
  convertirAM4a: ff.convertirAM4a,
  extraerWav: ff.extraerWav,
  picos: ff.picos,
  extraerAudio: ff.extraerAudio,
  crearProxy: ff.crearProxy,
  canales: f => canales.analizar(f),
  separarCanales: canales.separar,
};

const whisper = require('./whisper.cjs');

module.exports = { ffmpeg, whisper };
