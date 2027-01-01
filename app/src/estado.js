// Lo que hay en la pizarra, el guardado y el deshacer.
import { signal, computed, batch, effect, untracked } from '@preact/signals';
import { baseDe, comoEsta, ultimo } from '../comun/base.mjs';
import { GENERALES, RECETAS as DE_BEAGU, esGrabado, videoGrabado } from '../comun/beagu.mjs';
import { enlaces, lineaMio } from '../comun/estudio.mjs';

/** la dirección de la pizarra: «/» si va sola, «/pizarra/» dentro de Vortex Factory. `DENTRO`: es una pestaña de esa ventana */
export const BASE = location.pathname.replace(/[^/]*$/, ''), DENTRO = BASE !== '/' && parent !== window;
export const canal = signal(null), pizarra = signal(null), notas = signal(new Map()), vista = signal({ x: 60, y: 100, z: 1 });
export const elegida = signal(null), abierta = signal(null), buscador = signal(null), aviso = signal(null), error = signal(null), guardado = signal('si'), altos = signal(new Map());
export const pasado = signal([]), charla = signal(null);
export const actual = signal('ideas'), lista = signal(null), video = signal(null), ciclo = signal(null);
export const ventanaGrabado = signal(null); // de qué vídeo se sacan los shorts ({ faltan, dias }) o de cuál son los brutos ({ elige })
export const eligeArranque = signal(null); // { r, id, ganchos, elegido }: con qué arranque se monta un vídeo largo
export const ventanaAjustes = signal(false); // la primera vez, sin canal todavía, sale sola
export const programas = signal(null), ventanaProgramas = signal(false); // ffmpeg, Whisper y los demás: cuáles hay y cómo va lo que se baja
export const hoy = () => new Date().toLocaleDateString('sv');
const cliente = Math.random().toString(36).slice(2);
let version = 0, orden = 0, sucia = false, enviando = false, reloj;

export async function api(ruta, metodo = 'GET', datos) {
  let r;
  try { r = await fetch(BASE + 'api/' + ruta, { method: metodo, ...(datos ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(datos) } : {}) }); }
  catch { throw Object.assign(new Error('La pizarra se ha desconectado. Ciérrala y vuelve a abrirla desde el icono.'), { codigo: 0 }); }
  const o = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(o.error || 'Algo ha fallado.'), { codigo: r.status });
  return o;
}

export const carta = id => pizarra.value?.tarjetas.find(t => t.id === id);
export const notaDe = c => notas.value.get(c.nota);
export const tituloDe = c => (c.clase === 'encargo' ? c.titulo || 'Encargo sin título' : c.clase === 'montado' ? tituloMontado(c) : notaDe(c)?.titulo || (esGrabado(c.nota) ? videoGrabado(c.nota) : c.nota.split('/').pop().replace(/\.md$/i, '')));
const tituloMontado = c => { const r = carta(c.de); return montados.value.get(c.id)?.titulo || (r ? tituloDe(r).replace(/^\d{4}-\d\d-\d\d /, '') : 'Vídeo'); };
/** flechas que se ven: las del usuario, la que va de cada encargo a su resultado y la que va del resultado a su vídeo */
export const flechas = computed(() => (pizarra.value ? [...pizarra.value.flechas.map(([a, b]) => ({ a, b })), ...pizarra.value.tarjetas.filter(t => t.encargo).map(t => ({ a: t.encargo, b: t.id, fija: true })), ...pizarra.value.tarjetas.filter(t => t.de).map(t => ({ a: t.de, b: t.id, fija: true }))] : []));

let borraAviso;
export function avisa(texto, { deshacer: d = false } = {}) { aviso.value = { texto, deshacer: d }; clearTimeout(borraAviso); borraAviso = setTimeout(() => { aviso.value = null; }, 6000); }

/* ---------- cambiar y deshacer ---------- */
export function cambia(hace, { antes } = {}) {
  const previa = antes || pizarra.value, p = structuredClone(pizarra.value); hace(p);
  batch(() => { pasado.value = [...pasado.value.slice(-99), previa]; pizarra.value = p; if (elegida.value && !p.tarjetas.some(t => t.id === elegida.value)) elegida.value = null; });
  porGuardar();
}
export function mueveSinGuardar(id, x, y) { const p = pizarra.value; pizarra.value = { ...p, tarjetas: p.tarjetas.map(t => (t.id === id ? { ...t, x, y } : t)) }; }
export function deshacer() {
  const p = pasado.value.at(-1); if (!p) return;
  batch(() => { pizarra.value = p; pasado.value = pasado.value.slice(0, -1); aviso.value = null; if (elegida.value && !p.tarjetas.some(t => t.id === elegida.value)) elegida.value = null; });
  porGuardar();
}
export function ponVista(v) { vista.value = v; porGuardar(700); }

/* ---------- guardar ---------- */
function porGuardar(espera = 300) { if (guardado.value === 'conflicto') return; sucia = true; guardado.value = 'no'; clearTimeout(reloj); reloj = setTimeout(guarda, espera); }
const paquete = () => ({ version, cliente, orden: ++orden, tarjetas: pizarra.value.tarjetas, flechas: pizarra.value.flechas, vista: vista.value });
async function guarda() {
  if (enviando || !sucia || guardado.value === 'conflicto') return;
  enviando = true; sucia = false;
  try { version = Math.max(version, (await api(`pizarra/${canal.value.id}/${actual.value}`, 'PUT', paquete())).version); if (!sucia) guardado.value = 'si'; }
  catch (e) { if (e.codigo === 409) { guardado.value = 'conflicto'; } else { sucia = true; guardado.value = 'fallo'; clearTimeout(reloj); reloj = setTimeout(guarda, 3000); } }
  finally { enviando = false; if (sucia && guardado.value === 'no') { clearTimeout(reloj); reloj = setTimeout(guarda, 100); } }
}
/** espera a que esté guardado lo que se ve: Claude mira lo guardado */
async function guardaYa() {
  for (let i = 0; i < 60 && (sucia || enviando); i++) { clearTimeout(reloj); if (sucia && !enviando) await guarda(); if (guardado.value === 'conflicto' || guardado.value === 'fallo') break; if (enviando) await new Promise(r => setTimeout(r, 50)); }
  if (sucia || guardado.value === 'conflicto') throw new Error('Primero tiene que guardarse la pizarra.');
}

/* ---------- Claude ---------- */
export async function manda(que, datos = {}) {
  try { if (que === 'mira' || que === 'adelante' || que === 'habla') await guardaYa(); await api(`charla/${canal.value.id}/${actual.value}/${que}`, 'POST', datos); return true; }
  catch (e) { avisa(e.message); return false; }
}
/** pone en la pizarra un resultado de Claude, a la derecha de su encargo, o lo enseña si ya está */
export function traeResultado(r) {
  if (!carta(r.id)) {
    const e = carta(r.encargo), w = r.ideas ? 500 : 380, s = e ? hueco({ x: e.x + e.w + 140, y: e.y }, w, r.ideas ? 90 + 52 * r.ideas.length : 260) : sitioLibre(w, 300);
    cambia(p => p.tarjetas.push({ id: r.id, clase: 'resultado', nota: r.nota, estado: 'espera', ...(r.tipo ? { tipo: r.tipo, hecho: r.hecho } : {}), ...(r.ideas ? { ideas: r.ideas } : {}), ...(e ? { encargo: r.encargo } : {}), base: r.base, w, ...s }));
  }
  elegida.value = r.id; requestAnimationFrame(() => requestAnimationFrame(() => asoma(r.id)));
}
/** cómo está cada resultado: al día, desfasado (y por qué) o versión anterior */
export const como = computed(() => { const p = pizarra.value, n = notas.value; return new Map((p?.tarjetas || []).filter(t => t.clase === 'resultado').map(t => [t.id, comoEsta(p, t, n, tituloDe)])); });
export function dejaAsi(id) { const r = carta(id), { base } = baseDe(pizarra.value, carta(r.encargo), notas.value); cambia(p => { p.tarjetas.find(t => t.id === id).base = base; }); avisa('Se queda como está.', { deshacer: true }); }
export const esLargo = r => r.tipo === 'guion' || (!r.tipo && r.nota.startsWith('Guiones/')), esGuion = r => r.tipo === 'short' || esLargo(r);
export const guionDe = (id, k) => pizarra.value.tarjetas.find(t => t.idea?.de === id && t.idea.k === k);
export function ve(id) { elegida.value = id; requestAnimationFrame(() => asoma(id)); }
export const veLoDe = enc => ve(ultimo(pizarra.value, enc)?.id || enc);

const RECETAS = { ...GENERALES, ...DE_BEAGU };
const laReceta = k => [...notas.value.values()].find(n => n.tipo === 'receta' && n.titulo === RECETAS[k]);
/** el paso siguiente: un encargo con su receta, unido a lo que usa. Claude lo mira, pero no empieza hasta el visto bueno. */
function paso(receta, titulo, texto, usa, idea) {
  const p = pizarra.value, n = laReceta(receta), ya = n && p.tarjetas.find(t => t.clase === 'receta' && t.nota === n.ruta), o = carta(usa[0]), id = nuevoId(), rid = ya?.id || nuevoId(), s = hueco({ x: o.x + o.w + 140, y: o.y }, 320, 220);
  cambia(p => {
    p.tarjetas.push({ id, clase: 'encargo', titulo, texto, w: 320, ...(idea ? { idea } : {}), ...s }); usa.forEach(u => p.flechas.push([u, id]));
    if (n) { if (!ya) p.tarjetas.push({ id: rid, clase: 'receta', nota: n.ruta, w: 320, x: s.x, y: s.y + 280 }); p.flechas.push([rid, id]); }
  });
  ve(id); if (!n) avisa(`No encuentro la receta «${RECETAS[receta]}». Une otra al encargo si quieres.`);
  else if (charla.value?.trabajo) avisa('Te he dejado el encargo preparado. Claude está con otra cosa: pídeselo cuando termine.'); else manda('mira', { encargo: id });
}
export function hazGuion(r, k) {
  const corto = actual.value === 'shorts', brutos = corto ? pizarra.value.flechas.filter(f => f[1] === r.encargo).map(f => carta(f[0])).filter(t => t && esGrabado(t.nota)).map(t => t.id) : [];
  paso(corto ? 'short' : 'guion', `Guion: ${r.ideas[k].titulo}`, brutos.length ? 'Ya está grabado. Elige cada toma mirando los fotogramas y pon el bruto, los segundos, qué se ve y qué se oye. Si algo que prometía la idea no se ve, dilo y cámbialo. Lo único que puedes pedir que grabe es una frase en off, y escríbela.' : '', [r.id, ...brutos], { de: r.id, k });
}
export const revisaGuion = r => paso('revision', 'Revisa este guion', 'Dime dónde te irías y qué tres cambios harías.', [r.id]);
/** la revisión aprobada vuelve al guion que revisó */
export function corrigeGuion(r) { const g = pizarra.value.flechas.filter(f => f[1] === r.encargo).map(f => carta(f[0])).find(t => t?.clase === 'resultado' && esGuion(t)); if (!g) return avisa('No encuentro el guion de esta revisión.'); paso(g.tipo === 'short' ? 'short' : 'guion', 'Corrige el guion con la revisión', 'Aplica los cambios de la revisión y deja igual lo demás.', [g.id, r.id]); }

/* ---------- shorts sueltos ---------- */
export async function ponCiclo(c) { ciclo.value = await api('ciclo/' + canal.value.id, 'POST', c); }
export function marcaRed(id, red) { cambia(p => { const t = p.tarjetas.find(t => t.id === id), q = { ...t.publicado }; if (q[red]) delete q[red]; else q[red] = hoy(); if (Object.keys(q).length) t.publicado = q; else delete t.publicado; }); }
/** deja preparado el encargo de ideas, con lo mismo que usó el anterior; si ya hay uno sin pedir, lo pone al día */
export function pideShorts(faltan, dias) {
  const p = pizarra.value, n = laReceta('ideas'), r = n && p.tarjetas.find(t => t.clase === 'receta' && t.nota === n.ruta), deIdeas = p.tarjetas.filter(t => t.clase === 'encargo' && r && p.flechas.some(([a, b]) => a === r.id && b === t.id));
  const titulo = `Ideas para ${faltan === 1 ? '1 short suelto' : `${faltan} shorts sueltos`}`, texto = `Para publicar: ${dias}.\nPropón ${faltan * 2} para que elija ${faltan}.`, espera = deIdeas.find(e => !p.tarjetas.some(t => t.encargo === e.id));
  if (espera) { cambia(q => { Object.assign(q.tarjetas.find(t => t.id === espera.id), { titulo, texto }); }); ve(espera.id); return avisa('He puesto al día el encargo que tenías sin pedir. Cámbialo si quieres y pulsa «Mira mi pizarra».', { deshacer: true }); }
  const previo = deIdeas.at(-1), id = nuevoId(), rid = r?.id || nuevoId(), s = hueco({ x: r ? r.x + r.w + 140 : 610, y: r ? r.y : 0 }, 320, 220);
  const usa = previo ? p.flechas.filter(f => f[1] === previo.id).map(f => carta(f[0])).filter(t => t && t.clase !== 'resultado').map(t => t.id) : p.tarjetas.filter(t => t.clase === 'material' && !esGrabado(t.nota)).map(t => t.id);
  cambia(q => { q.tarjetas.push({ id, clase: 'encargo', titulo, texto, w: 320, ...s }); if (n && !r) q.tarjetas.push({ id: rid, clase: 'receta', nota: n.ruta, w: 320, ...hueco({ x: s.x - 460, y: s.y }, 320, 230) }); for (const u of new Set([...usa, ...(n ? [rid] : [])])) q.flechas.push([u, id]); });
  ve(id); avisa(n ? 'Te he dejado el encargo preparado. Cámbialo si quieres y pulsa «Mira mi pizarra».' : `No encuentro la receta «${RECETAS.ideas}». Une otra al encargo si quieres.`, { deshacer: true });
}
/** el short suelto que propone el guion de un vídeo largo, llevado a la pizarra «Shorts» */
export async function llevaSuelto(r) {
  const { nota } = r, t = tituloDe(r); if (!(await abrePizarra('shorts'))) return;
  await new Promise(s => requestAnimationFrame(() => requestAnimationFrame(s))); // que la otra pizarra ya esté pintada
  const m = pizarra.value.tarjetas.find(x => x.clase === 'material' && x.nota === nota), e = m && pizarra.value.flechas.find(f => f[0] === m.id); if (e) return veLoDe(e[1]);
  paso('short', `Short suelto de: ${t}`, 'Haz el short suelto que propone este guion, el que se entiende sin ver el vídeo largo.', [m?.id || ponNota('material', nota)]);
}

/* ---------- Beagu Studio ---------- */
export const grabados = computed(() => [...notas.value.values()].filter(n => n.tipo === 'grabado'));
export async function abreBeagu(donde) { avisa('Abriéndolo…'); try { await api(`beagu/${canal.value.id}/abre`, 'POST', donde === 'motion' ? { donde } : {}); if (donde === 'motion') avisa('Está en «Mis animaciones», en la carpeta «Pizarra».'); else if (video.value) avisa(`Si allí no sale este vídeo, elígelo arriba: «${video.value.nombre}».`); else aviso.value = null; } catch (e) { avisa(e.message); } }
/** la primera vez que hace falta una de sus recetas, se crea en Obsidian */
async function conReceta(k) { if (laReceta(k)) return true; try { await api('receta/' + canal.value.id, 'POST', { plantilla: k }); await cargaNotas(); return true; } catch (e) { avisa(e.message); return false; } }
/** el último encargo de esta pizarra que usa una de esas recetas */
export function hechoCon(k) { const p = pizarra.value, n = laReceta(k), r = n ? p.tarjetas.filter(t => t.clase === 'receta' && t.nota === n.ruta).map(t => t.id) : []; return p.tarjetas.findLast(t => t.clase === 'encargo' && p.flechas.some(([a, b]) => b === t.id && r.includes(a))); }
const aprobadoDe = vale => pizarra.value.tarjetas.filter(t => t.clase === 'resultado' && t.estado === 'ok' && vale(t) && !como.value.get(t.id)?.anterior).reduce((a, b) => (!a || (b.hecho || 0) >= (a.hecho || 0) ? b : a), null);
/** la tarjeta de lo grabado; si no está, se pone debajo de `cerca` */
function traeGrabado(nota, cerca) {
  const ya = pizarra.value.tarjetas.find(t => t.nota === nota); if (ya) return ya.id;
  const id = nuevoId(), s = cerca ? hueco({ x: cerca.x, y: cerca.y + (altos.value.get(cerca.id) || 230) + 40 }, 320, 330) : sitioLibre(320, 330);
  cambia(p => p.tarjetas.push({ id, clase: 'material', nota, w: 320, ...s })); return id;
}
const delVideo = () => aprobadoDe(esLargo) || pizarra.value.tarjetas.find(t => t.clase === 'material' && ['idea-video', 'video'].includes(notaDe(t)?.tipo)); // el guion aprobado o, si no hay, la idea
export async function pideRepaso(nota) {
  if (!(await conReceta('repaso'))) return; const g = delVideo(), m = traeGrabado(nota, g);
  paso('repaso', 'Qué tengo y qué me falta', g?.clase === 'resultado' ? 'Compara mi guion con lo que he grabado.' : 'No hay guion aprobado. Dime qué historia sale de lo grabado y qué le falta.', g ? [g.id, m] : [m]);
}
export async function pideMontaje(nota) {
  if (!(await conReceta('montaje'))) return; const g = delVideo(), r = aprobadoDe(t => t.tipo === 'repaso'), m = traeGrabado(nota, g);
  paso('montaje', 'Haz el guion de montaje', '', [r?.id, g?.id, m].filter(Boolean));
}
/** -> el título del que ya hay en Beagu Studio, si hay que preguntar */
export async function pasaMontaje(id, sustituye) {
  try {
    await guardaYa(); const { ya } = await api(`beagu/${canal.value.id}/montaje`, 'POST', { id, sustituye }); if (ya) return ya;
    pizarra.value = { ...pizarra.value, tarjetas: pizarra.value.tarjetas.map(t => (t.id === id ? { ...t, enBeagu: hoy() } : t)) }; porGuardar(); cargaLista(); avisa('Ya está en Brutos. Elige allí el gancho, en «Gancho y guion».'); // no se puede deshacer desde aquí
  } catch (e) { avisa(e.message); } return null;
}
/** shorts sueltos sin salir a grabar: el encargo, con lo grabado de un vídeo y el material que ya hay */
export async function shortsDe(nota, faltan, dias) {
  if (!(await conReceta('grabado'))) return; const mat = pizarra.value.tarjetas.filter(t => t.clase === 'material' && !esGrabado(t.nota)), n = faltan || 2;
  const m = traeGrabado(nota, mat.reduce((a, b) => (!a || b.y > a.y ? b : a), null));
  paso('grabado', `Shorts de «${videoGrabado(nota).replace(/^\d{4}-\d\d /, '')}»`, `${dias ? `Para publicar: ${dias}.\n` : ''}Hasta ${n * 2}, para que elija ${n}. Mejor pocas y buenas.`, [m, ...mat.map(t => t.id)]);
}

/* ---------- aprender de otros vídeos ---------- */
export const ventanaEstudio = signal(false);
/** un encargo con los enlaces y su receta. Empieza ya: pulsar el botón es el visto bueno */
export function estudiaVideos(texto, fijate) { const ids = enlaces(texto); return estudia('estudio', ids.length === 1 ? 'Aprender de este vídeo' : `Aprender de estos ${ids.length} vídeos`, ids.map(i => `https://youtu.be/${i}`), fijate); }
export const estudiaMios = (l, fijate) => estudia('mios', 'Aprender de cómo edito yo', l.map(lineaMio), fijate);
async function estudia(receta, titulo, lineas, fijate) {
  if (charla.value?.trabajo) return avisa('Claude está con otra cosa. Espera a que termine o páralo.'); if (!(await conReceta(receta))) return;
  const p = pizarra.value, n = laReceta(receta), ya = p.tarjetas.find(t => t.clase === 'receta' && t.nota === n.ruta), id = nuevoId(), rid = ya?.id || nuevoId(), s = ya ? hueco({ x: ya.x + ya.w + 140, y: ya.y }, 320, 220) : sitioLibre(320, 220);
  cambia(p => { p.tarjetas.push({ id, clase: 'encargo', titulo, texto: [...lineas, fijate.trim()].filter(Boolean).join('\n'), w: 320, ...s }); if (!ya) p.tarjetas.push({ id: rid, clase: 'receta', nota: n.ruta, w: 320, x: s.x, y: s.y + 280 }); p.flechas.push([rid, id]); });
  ve(id); await guardaYa(); manda('estudia', { encargo: id });
}

/* ---------- vídeos montados ---------- */
export const montados = signal(new Map());
export async function cargaMontados() { try { montados.value = new Map((await api('montados/' + canal.value.id)).map(m => [m.id, m])); } catch { /* se quedan los que había */ } }
const alMontado = (id, que, datos = {}) => api(`montado/${canal.value.id}/${actual.value}/${id}/${que}`, 'POST', datos);
export const montadoDe = r => pizarra.value.tarjetas.findLast(t => t.clase === 'montado' && t.de === r.id);
/** de qué brutos sale un resultado, si se sabe */
const brutosDe = r => pizarra.value.flechas.filter(f => f[1] === r.encargo).map(f => carta(f[0])).find(t => t && esGrabado(t.nota));
/** antes de montar: de un largo, con qué arranque; de un short sin brutos unidos, de qué vídeo son */
export async function montaDesde(r, id) {
  if (r.tipo === 'montaje') { try { const { ganchos, elegido } = await api(`arranques/${canal.value.id}/${r.id}`); if (ganchos.length > 1) { eligeArranque.value = { r, id, ganchos, elegido }; return; } } catch (e) { return avisa(e.message); } }
  else if (!brutosDe(r)) { if (!grabados.value.some(n => n.hayVoz || n.corto)) return avisa('Para montarlo necesito los brutos: cópialos en una carpeta dentro de «Shorts», o en «01 Brutos» de un vídeo, y sepáralos en Brutos.'); ventanaGrabado.value = { elige: nota => montar(id || r, { video: videoGrabado(nota) }) }; return; }
  montar(id || r);
}
/** monta el vídeo de un resultado; si aún no tiene tarjeta, la pone a su derecha */
export async function montar(de, datos = {}) {
  if (charla.value?.trabajo) return avisa('Claude está con otra cosa. Espera a que termine o páralo.'); let id = typeof de === 'string' ? de : null;
  if (!id) { const w = de.tipo === 'montaje' ? 560 : 320, s = hueco({ x: de.x + de.w + 140, y: de.y }, w, w === 320 ? 760 : 560); id = nuevoId(); cambia(p => p.tarjetas.push({ id, clase: 'montado', de: de.id, w, ...s })); }
  ve(id); try { await guardaYa(); await alMontado(id, 'monta', datos); } catch (e) { avisa(e.message); }
}
export async function pideCambio(id, texto) { try { await alMontado(id, 'cambia', { texto }); return true; } catch (e) { avisa(e.message); return false; } }
/** otro arranque, los favoritos que faltan o lo cambiado en la nota: `que` es 'arranca', 'favoritos' o 'nota' */
export async function rehaz(id, que, datos) { try { await alMontado(id, que, datos); avisa(que === 'arranca' ? 'Lo monto con ese arranque. Tarda un par de minutos.' : 'Me pongo con ello. Tarda unos minutos.'); } catch (e) { avisa(e.message); cargaMontados(); } }
export async function retocaMontado(id, largo) { try { await alMontado(id, 'retoca'); avisa(largo ? 'Lo preparo y abro el editor. Tarda un par de minutos.' : 'Lo preparo y abro el editor. Tarda medio minuto.'); } catch (e) { avisa(e.message); } }
export async function exportaMontado(id) { try { const { ruta } = await alMontado(id, 'exporta'); await cargaMontados(); avisa(`Guardado en ${ruta}`); } catch (e) { avisa(e.message); } }
export async function veVersion(id, n) { try { await alMontado(id, 've', { n }); await cargaMontados(); } catch (e) { avisa(e.message); } }
export async function pasaDavinci(id) { try { await alMontado(id, 'davinci'); avisa('Lo preparo y abro DaVinci. Tarda un par de minutos.'); } catch (e) { avisa(e.message); } }

function asoma(id) {
  const c = carta(id), b = document.querySelector('.pizarra')?.getBoundingClientRect(); if (!c || !b) return;
  const v = vista.value, z = Math.max(v.z, c.clase === 'montado' ? .85 : .6), h = altos.value.get(id) || 300, x = c.x * z + v.x, y = c.y * z + v.y;
  if (z === v.z && x > 10 && y > 70 && x + c.w * z < b.width - 10 && y + Math.min(h * z, b.height - 100) < b.height - 10) return;
  ponVista({ z, x: b.width / 2 - (c.x + c.w / 2) * z, y: Math.max(84, (b.height - h * z) / 2) - c.y * z });
}
function recibe(c) { if (c.canal === canal.value.id && c.pizarra === actual.value) charla.value = c; }
// lo que Claude ha terminado y aún no está en la pizarra: se pone, y se confirma cuando ya está guardado
effect(() => {
  const c = charla.value, ok = guardado.value; if (!c || !pizarra.value || ok === 'conflicto') return;
  for (const { resultado: r } of c.mensajes) { if (!r || r.colocado) continue; if (!untracked(() => carta(r.id))) { cargaNotas().then(() => { if (charla.value?.pizarra === c.pizarra && !carta(r.id)) traeResultado(r); }); } else if (ok === 'si') api(`charla/${canal.value.id}/${actual.value}/colocado`, 'POST', { id: r.id }).catch(() => {}); }
});

/** al cerrar la ventana, lo último que se haya hecho */
addEventListener('pagehide', () => {
  if ((!sucia && !enviando) || guardado.value === 'conflicto' || !pizarra.value) return;
  const b = JSON.stringify(paquete());
  fetch(`${BASE}api/pizarra/${canal.value.id}/${actual.value}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: b, keepalive: b.length < 60000 }).catch(() => {});
});

/* ---------- cargar ---------- */
export async function cargaNotas() { try { const l = await api('notas/' + canal.value.id); notas.value = new Map(l.map(n => [n.ruta, n])); } catch (e) { avisa(e.message); } }
async function carga(id) {
  const c = canal.value.id, [p, ch] = await Promise.all([api(`pizarra/${c}/${id}`), api(`charla/${c}/${id}`), cargaNotas()]);
  version = p.version; sucia = false; clearTimeout(reloj);
  batch(() => { actual.value = id; video.value = p.video || null; ciclo.value = p.ciclo || null; guardado.value = 'si'; pasado.value = []; elegida.value = abierta.value = buscador.value = aviso.value = null; vista.value = p.vista || { x: 60, y: 100, z: 1 }; pizarra.value = { tarjetas: p.tarjetas, flechas: p.flechas, sinVista: !p.vista }; charla.value = ch; });
  try { localStorage.setItem('ultima', id); } catch { /* sin memoria: se abrirá la de ideas */ }
}
export async function cargaLista() { try { lista.value = await api('pizarras/' + canal.value.id); } catch { /* se queda la que había */ } }
/** cambia de pizarra; antes guarda la que está abierta */
export async function abrePizarra(id) {
  if (id === actual.value) return true;
  try { if (guardado.value !== 'conflicto') await guardaYa(); await carga(id); cargaLista(); return true; } catch (e) { avisa(e.message); return false; }
}
export const videoDe = (de, k) => lista.value?.videos.find(v => v.idea?.de === de && v.idea.k === k);
export async function creaVideo(datos) {
  if (guardado.value !== 'conflicto') await guardaYa();
  const r = await api('video/' + canal.value.id, 'POST', datos); await cargaLista(); await abrePizarra(r.id);
  avisa(r.existia ? 'Vídeo creado. La carpeta ya existía y la he dejado como estaba.' : r.carpeta ? 'Vídeo creado, con su pizarra y su carpeta.' : 'Vídeo creado, pero sin carpeta: no encuentro el disco. Podrás crearla luego desde arriba.');
}
export async function creaCarpeta() { try { const r = await api(`video/${canal.value.id}/${actual.value}/carpeta`, 'POST', {}); await cargaLista(); avisa(r.carpeta ? 'Carpeta creada.' : 'Sigo sin encontrar el disco de los vídeos.'); } catch (e) { avisa(e.message); } }
export async function publica(si) { try { await api(`video/${canal.value.id}/${actual.value}/publica`, 'POST', { si }); await cargaLista(); } catch (e) { avisa(e.message); } }
let ultimaVez = 0; const refresca = () => { if (canal.value && Date.now() - ultimaVez > 1500) { ultimaVez = Date.now(); cargaLista(); } };
addEventListener('focus', refresca); effect(() => { if (guardado.value === 'si' && untracked(() => video.value)) refresca(); }); // aprobar el guion cambia el estado

/** si falta alguno, la primera vez se dice sin que lo pidan */
async function miraProgramas() { try { const e = await api('programas'); programas.value = e; if (!e.sinBeagu && (!e.claude || e.lista.some(p => !p.hay && !p.opcional)) && !localStorage.getItem('programas-visto')) ventanaProgramas.value = true; } catch { /* se puede seguir sin saberlo */ } }
export async function empieza() {
  try {
    canal.value = (await api('canales'))[0]; if (!canal.value) { ventanaAjustes.value = true; return; } let id = 'ideas'; try { id = localStorage.getItem('ultima') || id; } catch { /* nada */ }
    await carga(id).catch(e => { if (id === 'ideas' || e.codigo !== 404) throw e; return carga('ideas'); }); cargaLista(); cargaMontados(); miraProgramas();
  } catch (e) { error.value = e.message; return; }
  // dentro de Vortex Factory, los avisos van por el otro nombre de este mismo ordenador: el navegador solo abre 6 conexiones con cada uno, y esta, que no se cierra, le quitaría una a los vídeos del editor
  const av = new EventSource(DENTRO ? `http://${location.hostname === '127.0.0.1' ? 'localhost' : '127.0.0.1'}:${location.port}${BASE}api/avisos` : BASE + 'api/avisos'); let cortada = false, build = null;
  av.addEventListener('abre', e => { if (DENTRO) parent.postMessage({ vortex: 'abre', donde: JSON.parse(e.data).donde }, location.origin); });
  av.addEventListener('notas', e => { if (JSON.parse(e.data).canal === canal.value.id) cargaNotas(); });
  av.addEventListener('charla', e => recibe(JSON.parse(e.data)));
  av.addEventListener('pizarra', async e => { // la misma pizarra, cambiada en otra ventana: si aquí no hay nada a medias, se pone al día
    const d = JSON.parse(e.data); if (d.cliente === cliente || d.canal !== canal.value.id || d.pizarra !== actual.value || d.version <= version) return;
    if (sucia || enviando || guardado.value !== 'si') return;
    const p = await api(`pizarra/${canal.value.id}/${actual.value}`).catch(() => null); if (!p || sucia || enviando || p.version <= version) return;
    version = p.version; batch(() => { pizarra.value = { tarjetas: p.tarjetas, flechas: p.flechas }; pasado.value = []; if (elegida.value && !carta(elegida.value)) elegida.value = null; });
  });
  av.addEventListener('programas', e => { programas.value = JSON.parse(e.data); });
  av.addEventListener('ciclo', e => { const d = JSON.parse(e.data); if (d.canal === canal.value.id && actual.value === 'shorts') ciclo.value = d.ciclo; });
  av.addEventListener('montados', e => { if (JSON.parse(e.data).canal === canal.value.id) cargaMontados(); });
  av.addEventListener('lista', e => { if (JSON.parse(e.data).canal === canal.value.id) { cargaLista(); cargaMontados(); } });
  av.addEventListener('trabajo', e => { const d = JSON.parse(e.data); if (charla.value && d.canal === canal.value.id && d.pizarra === actual.value) charla.value = { ...charla.value, trabajo: d.trabajo }; });
  av.addEventListener('hola', async e => {
    const { version: v } = JSON.parse(e.data); build ??= v;
    // hay una versión nueva: la ventana se recarga cuando no hay nada a medio escribir
    if (v !== build) { const r = async () => { if (sucia) await guarda(); if (sucia || abierta.value || document.querySelector('.chat textarea')?.value.trim()) setTimeout(r, 4000); else if (DENTRO) { build = v; parent.postMessage({ vortex: 'nueva' }, location.origin); } else location.reload(); }; r(); }
    api(`charla/${canal.value.id}/${actual.value}`).then(recibe).catch(() => {}); if (cortada) cargaMontados(); if (cortada) { cortada = false; cargaNotas(); if (sucia) guarda(); } });
  av.onerror = () => { cortada = true; };
}

/* ---------- lo que se puede hacer ---------- */
const nuevoId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** un sitio libre cerca del centro de lo que se está viendo */
export function sitioLibre(w = 320, h = 230) {
  const c = document.querySelector('.pizarra').getBoundingClientRect(), v = vista.value;
  const r = { x: (c.width / 2 - v.x) / v.z - w / 2, y: (c.height / 2 - v.y) / v.z - h / 2 };
  return hueco(r, w, h);
}
/** baja desde `r` hasta que cabe sin pisar otra tarjeta */
function hueco(r, w, h) {
  for (let i = 0; i < 200; i++) { const t = pizarra.value.tarjetas.find(t => r.x < t.x + t.w + 24 && t.x < r.x + w + 24 && r.y < t.y + (altos.value.get(t.id) || 230) + 24 && t.y < r.y + h + 24); if (!t) break; r.y = t.y + (altos.value.get(t.id) || 230) + 40; }
  return r;
}
export function ponNota(clase, ruta) { const id = nuevoId(), s = sitioLibre(); cambia(p => p.tarjetas.push({ id, clase, nota: ruta, w: 320, ...s })); elegida.value = id; return id; }
export function ponEncargo() { const id = nuevoId(), s = sitioLibre(); cambia(p => p.tarjetas.push({ id, clase: 'encargo', titulo: '', texto: '', w: 320, ...s })); batch(() => { elegida.value = id; abierta.value = id; }); return id; }
export function quita(id) {
  const c = carta(id), t = tituloDe(c);
  cambia(p => { p.tarjetas = p.tarjetas.filter(t => t.id !== id); p.tarjetas.forEach(t => { if (t.encargo === id) delete t.encargo; if (t.de === id) delete t.de; }); p.flechas = p.flechas.filter(f => !f.includes(id)); });
  avisa(c.clase === 'encargo' ? 'Encargo quitado.' : c.clase === 'montado' ? 'Vídeo quitado de la pizarra. Lo que hayas exportado sigue en su carpeta.' : `«${t}» ya no está en la pizarra. ${esGrabado(c.nota) ? 'En Brutos sigue igual.' : 'La nota sigue en su sitio.'}`, { deshacer: true });
}
export function une(a, b) {
  const p = carta(a), q = carta(b); if (!p || !q || a === b) return;
  if (q.clase !== 'encargo') return avisa('Las flechas van hasta un encargo.');
  if (p.clase === 'encargo') return avisa('Une el resultado de ese encargo, no el encargo.');
  if (pizarra.value.flechas.some(f => f[0] === a && f[1] === b)) return avisa('Ya estaban unidas.');
  if (saleDe(a, b)) return avisa('Ese resultado sale de este encargo, así que no puede usarlo.');
  cambia(x => x.flechas.push([a, b]));
}
/** ¿lo que hay en `a` depende del encargo `enc`? */
function saleDe(a, enc, vistos = new Set()) { if (vistos.has(a)) return false; vistos.add(a); const e = carta(a)?.encargo; return !!e && (e === enc || pizarra.value.flechas.some(f => f[1] === e && saleDe(f[0], enc, vistos))); }
export function suelta(a, b) { cambia(p => { p.flechas = p.flechas.filter(f => f[0] !== a || f[1] !== b); }); avisa('Flecha quitada.', { deshacer: true }); }
export function decide(id, estado, k) { cambia(p => { const t = p.tarjetas.find(t => t.id === id); (k === undefined ? t : t.ideas[k]).estado = estado; }); }
