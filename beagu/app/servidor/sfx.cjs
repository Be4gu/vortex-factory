'use strict';
/* Efectos de sonido de la carpeta que diga quien usa la app en sus ajustes (servidor/ajustes.cjs), SOLO LECTURA: para usar uno se COPIA a medios/.
   Si la carpeta es solo de efectos, vale cualquier audio. Si la comparte con la música, se sabe cuáles son por el nombre que les pone Epidemic Sound:
   canciones «ES_Título - Artista.mp3» y efectos «ES_Categoría, Tipo, Nombre - Epidemic Sound.mp3». */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const SFX = /^ES_(.+?) - Epidemic Sound(?: - [\d-]+)?\.(mp3|wav|m4a|ogg|flac)$/i;
const CUALQUIERA = /^(.+?)\.(mp3|wav|m4a|ogg|flac)$/i;
/** su nombre y su extensión si vale como efecto; `solo`: la carpeta es solo de efectos */
const casa = (archivo, solo) => SFX.exec(archivo) || (solo ? CUALQUIERA.exec(archivo) : null);
const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** [{ archivo, nombre, ext }] de los efectos de la carpeta que contienen todas las palabras de `q` (sin tildes ni mayúsculas) */
function listar(dir, q = '', max = 200, solo = false) {
  let nombres = [];
  try { nombres = fs.readdirSync(dir); } catch (e) { return []; }
  const palabras = sinTildes(q).split(/[\s,]+/).filter(Boolean);
  return nombres.map(archivo => ({ archivo, m: casa(archivo, solo) })).filter(x => x.m)
    .map(x => ({ archivo: x.archivo, nombre: x.m[1], ext: x.m[2].toLowerCase() }))
    .filter(x => { const n = sinTildes(x.nombre); return palabras.every(p => n.includes(p)); })
    .sort((a, b) => a.nombre.localeCompare(b.nombre)).slice(0, max);
}
/** ruta completa de un efecto por su nombre de archivo (sin carpetas); null si no es un efecto de la carpeta */
function ruta(dir, archivo, solo = false) {
  const a = String(archivo || '');
  if (!casa(a, solo) || a !== path.basename(a) || a.includes('\0')) return null;
  const f = path.join(dir, a);
  try { return fs.statSync(f).isFile() ? f : null; } catch (e) { return null; }
}
/** id y archivo de medios/ con los que se guarda el efecto («sfx-…»); mismo efecto, mismo id */
function destino(archivo) {
  const m = casa(String(archivo), true);
  const slug = (m ? m[1] : String(archivo)).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50).toLowerCase() || 'efecto';
  const id = 'sfx-' + slug.slice(0, 44) + '-' + createHash('md5').update(String(archivo)).digest('hex').slice(0, 4);
  return { id, archivo: id + '.' + (m ? m[2].toLowerCase() : 'mp3') };
}

module.exports = { listar, ruta, destino, SFX };
