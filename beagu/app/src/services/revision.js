import { esperarTrabajo } from './servidor.js';

/* ---------- revisor del vídeo terminado (servidor/revisar.cjs) ---------- */
/** @typedef {{ archivo: string, id: string, tam: number, fecha: number, revisado: boolean }} Final */
/** @typedef {{ nivel: 'arreglar' | 'mirar', tipo: string, de: number, a: number, titulo: string, detalle: string }} Aviso */
/** @typedef {{ cambios: number, planos: number, seguido: number, en: number, referencia: { nombre: string, cambios: number, seguido: number } | null, voz: number | null, saluda: boolean, frase: string, rotulo: number | null }} Arranque */
/** @typedef {{ id: string, nombre: string, existe: boolean, dur: number, w: number, h: number, fecha: string, leidos: boolean, avisos: Aviso[], arranque: Arranque, resumen: { arreglar: number, mirar: number, cambios: number[], planoMedio: number, lufs: number | null, conVoz: boolean }, sonido: number[], rotulos: { de: number, a: number, texto: string }[], min: string, minis: number, cadaMini: number }} Informe */

async function pedir(orden, cuerpo = null) {
  let r;
  try { r = await fetch('api/revision' + orden, cuerpo ? { method: 'POST', body: JSON.stringify(cuerpo), headers: { 'Content-Type': 'application/json' } } : { cache: 'no-store' }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'El servidor no ha podido hacerlo.');
  return j;
}
/** @returns {Promise<Final[]>} los vídeos de su carpeta «03 Final», el más nuevo primero */
const listarFinales = video => pedir('?video=' + encodeURIComponent(video)).then(j => j.finales);
/** @returns {Promise<Informe>} */
const leerInforme = id => pedir('/informe?id=' + encodeURIComponent(id));
const conTrabajo = orden => async (cuerpo, opc) => esperarTrabajo((await pedir('/' + orden, cuerpo)).trabajo, opc);
/** mira el vídeo entero ({ video, archivo }): alrededor de un minuto por cada diez */
const revisarFinal = conTrabajo('revisar');
/** transcribe lo que se dice en un vídeo ya revisado ({ id }) */
const escucharFinal = conTrabajo('escuchar');
const urlFinal = id => 'api/revision/video?id=' + encodeURIComponent(id);

export { listarFinales, leerInforme, revisarFinal, escucharFinal, urlFinal };
