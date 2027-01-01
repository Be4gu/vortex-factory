import { DB } from './db.js';
import { usoMedios } from './servidor.js';

/* ---------- espacio de app/medios (N.4) ----------
   Cuánto pesa la carpeta de medios y qué archivos no usa ningún proyecto. Nada se borra solo: el diálogo «Espacio de medios…» enseña la lista y
   pide confirmación. «Usado» = su dirección (medios/…) o su id aparece en algún proyecto guardado en el navegador o en el que está abierto.
   Los archivos de las últimas 24 h no se ofrecen (pueden ser de un proyecto que el conector de Claude acaba de crear y aún no se ha abierto). */
const DIA = 24 * 3600e3;

/** el archivo de medios/ del que sale uno derivado: la onda y el sonido aparte (medios/picos/X.mp4.json|.m4a) y la copia ligera (medios/X.proxy.mp4) */
function origenDe(archivo) {
  const nombre = archivo.split('/').pop() || '';
  if (archivo.startsWith('medios/picos/')) return 'medios/' + nombre.replace(/[.](json|m4a)$/i, '');
  const m = /^(.*)[.]proxy[.]mp4$/i.exec(nombre);
  return m ? 'medios/' + m[1] + '.' : null; // con el punto final: vale cualquier extensión del original
}
const idDe = archivo => ((archivo.split('/').pop() || '').replace(/[.][^.]+$/, '')).replace(/[.]proxy$/i, '');

/** el texto de todos los proyectos guardados (y del abierto): donde se busca qué medios se usan */
async function textoDeProyectos(docAbierto = null) {
  const recs = await DB.all('projects').catch(() => []);
  return recs.map(r => JSON.stringify(r.doc || {})).join('\n') + (docAbierto ? '\n' + JSON.stringify(docAbierto) : '');
}
/** ¿lo usa algún proyecto? (`texto`: lo que da textoDeProyectos) */
function usado(archivo, texto) {
  const origen = origenDe(archivo);
  if (archivo.startsWith('medios/picos/') ? texto.includes(origen) : texto.includes(archivo)) return true;
  if (origen && !archivo.startsWith('medios/picos/') && texto.includes(origen)) return true; // la copia ligera de un vídeo en uso
  return texto.includes('"' + idDe(archivo) + '"');
}
/** @returns {Promise<{ total: number, otros: number, carpeta: string, usados: import('./servidor.js').ArchivoMedio[], sobrantes: import('./servidor.js').ArchivoMedio[], recientes: number } | null>} */
async function analizarMedios(docAbierto = null, ahora = Date.now()) {
  const uso = await usoMedios(); if (!uso) return null;
  const texto = await textoDeProyectos(docAbierto), usados = [], sobrantes = []; let recientes = 0;
  for (const a of uso.archivos) {
    if (usado(a.archivo, texto)) usados.push(a);
    else if (ahora - a.mtime < DIA) recientes++;
    else sobrantes.push(a);
  }
  sobrantes.sort((x, y) => y.bytes - x.bytes);
  return { total: uso.total, otros: uso.otros, carpeta: uso.carpeta, usados, sobrantes, recientes };
}

export { analizarMedios, usado, origenDe, textoDeProyectos };
