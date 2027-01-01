'use strict';
/* Transcribir una carpeta entera (Fase P.1): lo que no depende de Whisper ni de ffmpeg.
   - listarMedios: los vídeos y audios de una carpeta, por orden de nombre (no entra en subcarpetas).
   - horaDeNombre: la fecha y hora de un nombre de móvil (VID_AAAAMMDD_HHMMSS_NNN.mp4).
   - guionDelDia: el .md con los tiempos de cada clip (una frase por línea, [m:ss]), con las tomas falsas marcadas (✂).
   Sin dependencias. */
const fs = require('node:fs');
const path = require('node:path');

const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.mkv', '.avi', '.webm', '.mts', '.m2ts', '.mxf'];
const AUDIO_EXT = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.weba'];

/** los vídeos y audios de la carpeta (sin entrar en subcarpetas), por nombre. Lanza si no es una carpeta. -> [rutas absolutas] */
function listarMedios(carpeta) {
  const dir = path.resolve(String(carpeta || ''));
  let st; try { st = fs.statSync(dir); } catch (e) { throw new Error(`No existe la carpeta «${dir}».`); }
  if (!st.isDirectory()) throw new Error(`«${dir}» no es una carpeta.`);
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && [...VIDEO_EXT, ...AUDIO_EXT].includes(path.extname(e.name).toLowerCase()) && !e.name.startsWith('.'))
    .map(e => path.join(dir, e.name)).sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'es', { numeric: true }));
}

/** VID_20261103_144605_201.mp4 -> { fecha: '2026-11-03', hora: '14:46:05' } (hora del móvil, tal cual); null si el nombre no la trae */
function horaDeNombre(nombre) {
  const m = /(?:^|[^0-9])(20\d{2})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})(?:[^0-9]|$)/.exec(path.basename(String(nombre)));
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31 || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) return null;
  return { fecha: `${m[1]}-${m[2]}-${m[3]}`, hora: `${m[4]}:${m[5]}:${m[6]}` };
}

/** 83.4 -> «1:23»; con 1 h o más, «1:02:03» */
function mmss(t) {
  const n = Math.max(0, Math.round(+t || 0)), h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), s = n % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** ¿cae la frase [desde, hasta] dentro de un tramo a quitar (la mitad o más de ella)? -> el motivo o '' */
function motivoDeQuitar(tramos, desde, hasta) {
  const d = Math.max(hasta - desde, .001);
  for (const t of tramos || []) {
    if (t.accion !== 'quitar') continue;
    if (Math.min(hasta, t.hasta) - Math.max(desde, t.desde) >= d * .5) return t.motivo || 'toma falsa';
  }
  return '';
}

/** El «guion del día» en Markdown. clips: [{ nombre, dur, frases: [{ desde, hasta, texto }], tomas?: { tomas, quitar, tramos }, dudosos?: [{ desde, hasta, motivo }], error? }]
 *  opciones: { titulo, modelo, fecha } */
function guionDelDia(clips, { titulo = 'Guion del día', modelo = '', fecha = '' } = {}) {
  const hechos = clips.filter(c => !c.error), total = hechos.reduce((s, c) => s + (+c.dur || 0), 0), nTomas = hechos.reduce((s, c) => s + ((c.tomas && c.tomas.tomas) || 0), 0);
  const out = [`# ${titulo}`, '',
    `_${hechos.length} clip${hechos.length === 1 ? '' : 's'} · ${mmss(total)} en total · ${nTomas} ${nTomas === 1 ? 'toma falsa detectada' : 'tomas falsas detectadas'}${modelo ? ` · Whisper ${modelo}` : ''}${fecha ? ` · ${fecha}` : ''}._`,
    '_Los tiempos son los de cada clip. ✂ marca lo que el detector quitaría (tomas falsas y muletillas); lo dudoso de Whisper (bucles, texto sin voz) no sale._', ''];
  clips.forEach((c, i) => {
    const h = horaDeNombre(c.nombre);
    out.push(`## ${i + 1}. ${c.nombre} (${mmss(c.dur)})${h ? ` · ${h.hora}` : ''}`);
    if (c.error) { out.push(`_No se ha podido transcribir: ${c.error}_`, ''); return; }
    const notas = [];
    if (c.tomas && c.tomas.tomas) notas.push(`${c.tomas.tomas} ${c.tomas.tomas === 1 ? 'toma falsa' : 'tomas falsas'} (${Math.round(c.tomas.quitar)} s)`);
    if (c.dudosos && c.dudosos.length) notas.push(`dudoso de Whisper: ${c.dudosos.map(d => `${mmss(d.desde)}–${mmss(d.hasta)} ${d.motivo}`).slice(0, 4).join(', ')}`);
    if (c.privacidad && c.privacidad.length) notas.push(`⚠ privacidad: ${c.privacidad.map(a => `${mmss(a.desde)}–${mmss(a.hasta)} ${a.motivos.join(' + ')}`).slice(0, 6).join('; ')}`);
    if (c.datos && c.datos.length) notas.push(`⚠ datos que no cuadran con el GPX: ${c.datos.map(d => `${mmss(d.desde)} ${d.aviso}`).slice(0, 5).join('; ')}`);
    if (notas.length) out.push(`_${notas.join(' · ')}_`);
    if (!c.frases || !c.frases.length) out.push('_(sin voz)_');
    for (const f of c.frases || []) { const q = motivoDeQuitar(c.tomas && c.tomas.tramos, f.desde, f.hasta); out.push(`[${mmss(f.desde)}] ${q ? '✂ ' : ''}${f.texto}`); }
    out.push('');
  });
  return out.join('\n').replace(/\n+$/, '\n');
}

module.exports = { VIDEO_EXT, AUDIO_EXT, listarMedios, horaDeNombre, mmss, motivoDeQuitar, guionDelDia };
