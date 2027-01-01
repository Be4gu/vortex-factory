import { esperarTrabajo } from './servidor.js';

/* ---------- brutos separados y guion de montaje (servidor/brutos.cjs y servidor/guion.cjs) ---------- */
/** @typedef {{ de: number, a: number, texto: string, falsa?: boolean }} FraseBruto */
/** @typedef {{ id: string, clip: string, corto: string, de: number, a: number, tipo: string, auto?: string, camara: string, mejor?: number, mini: number, frases: FraseBruto[], fav?: boolean, fuera?: boolean, privado?: string[], sinVoz?: boolean, elegido?: string, acorta?: boolean, resto?: boolean }} Plano */
/** @typedef {{ nombre: string, corto: string, hora: string, fecha: string, dur: number, transcrito: boolean, existe: boolean, min: string, minis: [number, number][] }} ClipBruto */
/** @typedef {{ clip: string, corto: string, de: number, a: number, trozos: [number, number][], dur: number, texto: string, encima?: { clip: string, corto: string, de: number, a: number, dur: number, en: number, efecto?: string }[], rotulo?: string, nota?: string, efecto?: string, transicion?: string, avisos?: string[], fuera?: boolean, elegido?: boolean }} Tramo */
/** @typedef {{ titulo: string, creado: string, elegido: string | null, ganchos: { id: string, titulo: string, porque: string, tramos: Tramo[], dur: number, avisos: string[] }[], bloques: { titulo: string, nota?: string, tramos: Tramo[], dur: number }[], notas?: string, dur: number }} Guion */
/** @typedef {{ id: string, nombre: string, dur: number, clips: ClipBruto[], audios?: { nombre: string, dur: number, transcrito: boolean, nuevo?: boolean, frases: FraseBruto[] }[], planos: Plano[], sinTranscribir: string[], guion: Guion | null, tipos: Record<string, string>, efectos: Record<string, string>, transiciones: Record<string, string> }} Ficha */

async function pedir(orden, cuerpo = null) {
  let r;
  try { r = await fetch('api/brutos' + (orden ? '/' + orden : ''), cuerpo ? { method: 'POST', body: JSON.stringify(cuerpo), headers: { 'Content-Type': 'application/json' } } : { cache: 'no-store' }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'El servidor no ha podido hacerlo.');
  return j;
}
/** @returns {Promise<{ fichas: { id: string, nombre: string }[], videos: { nombre: string, brutos: number, ficha: string | null, finales?: number }[], raiz?: string }>} */
const listarBrutos = () => pedir('');
/** @returns {Promise<Ficha>} */
const leerFicha = id => pedir('ficha?id=' + encodeURIComponent(id));
/** @returns {Promise<string>} cambia cuando cambia algo de la ficha (Claude ha escrito el guion, hay una transcripción nueva…) */
const selloFicha = id => pedir('sello?id=' + encodeURIComponent(id)).then(j => j.sello);
const cambiarPlanos = (id, cambios) => pedir('cambiar', { id, cambios });
/** pone, cambia (con `id`) o quita (con `quitar`) un trozo elegido: { id?, clip, de, a, acorta?, quitar? } */
const guardarTrozo = (id, trozo) => pedir('trozo', { id, trozo });
/** @returns {Promise<{ guion: Guion }>} */
const editarGuion = (id, cambio) => pedir('guion', { id, ...cambio });
/** @typedef {{ menu: string | null, nuevo: boolean, otio: string, tramos: number, recursos: number, transiciones: number, rotulos: number, duracion: number, avisos: string[] }} Montaje */
/** @returns {Promise<Montaje>} deja el montaje listo para lanzarlo desde el menú de DaVinci (servidor/davinci.cjs) */
const montarEnDaVinci = id => pedir('davinci', { id });
const conTrabajo = orden => async (cuerpo, opc) => esperarTrabajo((await pedir(orden, cuerpo)).trabajo, opc);
/** separa los brutos de un vídeo del canal ({ video }) o vuelve a mirar una ficha ({ id }) */
const separarBrutos = conTrabajo('separar');
const transcribirBrutos = conTrabajo('transcribir');
const urlClip = (id, clip) => `api/brutos/video?id=${encodeURIComponent(id)}&clip=${encodeURIComponent(clip)}`;

export { listarBrutos, leerFicha, selloFicha, cambiarPlanos, guardarTrozo, editarGuion, montarEnDaVinci, separarBrutos, transcribirBrutos, urlClip };
