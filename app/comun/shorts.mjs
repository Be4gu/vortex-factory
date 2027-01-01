// Los shorts sueltos: cuántos faltan hasta el siguiente vídeo largo y dónde se ha publicado cada uno.
// Lo usan el servidor y la pantalla, para que los dos cuenten igual.
import { ultimo } from './base.mjs';

export const REDES = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram' };
export const FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const dia = t => { if (!FECHA.test(t || '')) return NaN; const d = Date.parse(t + 'T00:00:00Z'); return Number.isNaN(d) ? d : new Date(d).toISOString().slice(0, 10) === t ? d / 864e5 : NaN; }; // el 30 de febrero no vale
const texto = d => new Date(d * 864e5).toISOString().slice(0, 10);
export const suma = (t, n) => texto(dia(t) + n);

/** -> null si las fechas valen, o qué les pasa */
export function malCiclo({ ultimo: a, siguiente: b, deVideo } = {}) {
  if (!(dia(b) > dia(a))) return 'El siguiente vídeo tiene que salir después del último.';
  if (dia(b) - dia(a) > 62) return 'Entre un vídeo y otro hay más de dos meses. Revisa las fechas.';
  return Number.isInteger(deVideo) && deVideo >= 0 && deVideo <= 40 ? null : 'Pon cuántos shorts del vídeo tienes.';
}
/** los días en que toca short: el del vídeo largo y después cada dos, hasta la víspera del siguiente */
export function huecos({ ultimo: a, siguiente: b }) { const l = []; for (let d = dia(a); d < dia(b); d += 2) l.push(texto(d)); return l; }

/** los shorts sueltos con guion aprobado; si uno corrige a otro, solo cuenta el corregido */
export function sueltos(p) {
  const listos = p.tarjetas.filter(t => t.clase === 'resultado' && t.tipo === 'short' && t.estado === 'ok' && (!t.encargo || ultimo(p, t.encargo)?.id === t.id));
  return listos.filter(t => !listos.some(o => o !== t && o.encargo && p.flechas.some(([a, b]) => a === t.id && b === o.encargo)));
}
/** -> { dias, propios, faltan, para: [días sin cubrir], acabado } */
export function cuenta(ciclo, p, hoy) {
  const dias = huecos(ciclo), primero = t => Object.values(t.publicado || {}).sort()[0], propios = sueltos(p).filter(t => !primero(t) || primero(t) >= ciclo.ultimo).length;
  const quedan = dias.filter(d => d >= hoy), faltan = Math.max(0, Math.min(dias.length - ciclo.deVideo - propios, quedan.length));
  return { dias, propios, faltan, para: faltan ? quedan.slice(-faltan) : [], acabado: hoy >= ciclo.siguiente };
}
