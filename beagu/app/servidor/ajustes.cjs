'use strict';
/* Los ajustes de quien usa la app: su nombre, dónde guarda los vídeos, su música y sus efectos, y su marca. Están en ajustes.json, en la carpeta de la app y fuera de git
   (o donde diga VORTEX_AJUSTES). Todo es opcional: sin él, la app funciona con valores neutros. Los escribe la pantalla «Ajustes» de la pizarra.
   { autor, canal, carpetaVideos, otrasCarpetas: [], musica, efectos,           carpetas; `musica` y `efectos` pueden ser la misma
     marca: { principal: { nombre, usuario, colores, alias: [] }, burbujas: {…} },  lo que cambia de docs/marca/*.json; `alias`: nombres antiguos del kit en proyectos ya hechos
     sonidos: { golpe: { archivo, from, dur, vol }, … },                         qué efecto suena en cada elemento rápido (src/model/motion-elements.js)
     referencia: { nombre, cambios, seguido } }                                  su vídeo que mejor arranca, para comparar (servidor/revisar.cjs) */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP = process.env.BEAGU_CARPETA ? path.resolve(process.env.BEAGU_CARPETA) : path.join(__dirname, '..');
const archivo = (app = APP) => process.env.VORTEX_AJUSTES || path.join(app, 'ajustes.json');
let memoria = { f: '', m: -1, o: {} };
function leer(app = APP) {
  const f = archivo(app); let m = 0; try { m = fs.statSync(f).mtimeMs; } catch (e) { return {}; }
  if (memoria.f !== f || memoria.m !== m) { let o = {}; try { o = JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (e) { console.error('No se puede leer ' + f + ': ' + e.message); } memoria = { f, m, o }; }
  return memoria.o;
}
function guardar(cambios, app = APP) { const f = archivo(app), o = { ...leer(app), ...cambios }; for (const k of Object.keys(o)) if (o[k] === '' || o[k] === null) delete o[k]; fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 2) + '\n'); fs.renameSync(f + '.tmp', f); return o; }
/** dónde están la canciones y los efectos: { musica, efectos, juntos }. Sin decirlo, en musica/ y musica/efectos/ de la app */
function sonidos(app = APP) {
  const a = leer(app), dir = (v, si) => (typeof v === 'string' && v.trim() ? path.resolve(v.trim()) : si), musica = dir(a.musica, path.join(app, 'musica')), efectos = dir(a.efectos, path.join(app, 'musica', 'efectos'));
  return { musica, efectos, juntos: musica.toLowerCase() === efectos.toLowerCase() };
}
/** la carpeta de los vídeos del canal */
const carpetaVideos = (app = APP) => { const v = leer(app).carpetaVideos; return typeof v === 'string' && v.trim() ? v.trim() : path.join(os.homedir(), 'Videos', 'Vortex Factory'); };
/** lo que necesita la página, como un programita que se carga antes que ella: window.vortexAjustes */
const paraLaPagina = (app = APP) => { const { marca = {}, sonidos: s = {}, canal = '' } = leer(app); return 'window.vortexAjustes = ' + JSON.stringify({ marca, sonidos: s, canal }).replace(/</g, '\\u003c') + ';\n'; };

module.exports = { archivo, leer, guardar, sonidos, carpetaVideos, paraLaPagina };
