// Los datos propios de cada pizarra: dónde está cada tarjeta, las flechas, los encargos y lo aprobado.
// El contenido de las notas no se guarda aquí: vive en Obsidian (docs/adr/0002).
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Fallo, escribir } from './notas.mjs';
import { siembra } from './shorts.mjs';
import { FECHA, REDES } from '../comun/shorts.mjs';

const CLASES = new Set(['material', 'receta', 'encargo', 'resultado', 'montado']), ESTADOS = new Set(['espera', 'ok', 'no']);
const ID = /^[\w-]{1,60}$/, COPIAS = 14;
const num = (v, si = 0) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : si);
const txt = (v, max = 20000) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Deja pasar solo lo que una pizarra puede tener. */
export function revisar({ tarjetas, flechas, vista } = {}) {
  if (!Array.isArray(tarjetas) || !Array.isArray(flechas) || tarjetas.length > 2000) throw new Fallo(400, 'La pizarra no tiene el formato correcto.');
  const ids = new Map();
  const t = tarjetas.map(c => {
    if (!c || !ID.test(c.id) || ids.has(c.id) || !CLASES.has(c.clase)) throw new Fallo(400, 'Hay una tarjeta que no es válida.');
    ids.set(c.id, c.clase);
    const o = { id: c.id, clase: c.clase, x: num(c.x), y: num(c.y), w: Math.min(900, Math.max(200, num(c.w, 300))) };
    if (c.clase === 'encargo') { o.titulo = txt(c.titulo, 300); o.texto = txt(c.texto); if (ID.test(c.idea?.de || '') && Number.isInteger(c.idea.k)) o.idea = { de: c.idea.de, k: c.idea.k }; } else if (c.clase === 'montado') { if (ID.test(c.de || '')) o.de = c.de; } else o.nota = txt(c.nota, 400);
    if (c.clase === 'resultado') {
      o.estado = ESTADOS.has(c.estado) ? c.estado : 'espera'; if (ID.test(c.encargo || '')) o.encargo = c.encargo;
      if (c.base && typeof c.base === 'object') o.base = Object.fromEntries(Object.entries(c.base).filter(([k, v]) => ID.test(k) && typeof v === 'string' && v.length < 80).slice(0, 200)); // cómo estaba lo que usó
      if (['ideas', 'guion', 'short', 'revision', 'repaso', 'montaje', 'estudio', 'otro'].includes(c.tipo)) o.tipo = c.tipo; if (o.tipo === 'montaje' && FECHA.test(c.enBeagu || '')) o.enBeagu = c.enBeagu; if (Number.isFinite(c.hecho)) o.hecho = c.hecho;
      const pub = Object.fromEntries(Object.keys(REDES).filter(k => FECHA.test(c.publicado?.[k] || '')).map(k => [k, c.publicado[k]])); if (Object.keys(pub).length) o.publicado = pub;
      if (Array.isArray(c.ideas)) o.ideas = c.ideas.slice(0, 100).map(i => ({ titulo: txt(i?.titulo, 300), estado: ESTADOS.has(i?.estado) ? i.estado : 'espera' }));
    }
    return o;
  });
  for (const c of t) { if (c.encargo && ids.get(c.encargo) !== 'encargo') delete c.encargo; if (c.de && ids.get(c.de) !== 'resultado') delete c.de; }
  const vistas = new Set(), f = [];
  for (const [a, b] of flechas) { const k = `${a}>${b}`; if (ids.has(a) && !['encargo', 'montado'].includes(ids.get(a)) && ids.get(b) === 'encargo' && !vistas.has(k)) { vistas.add(k); f.push([a, b]); } }
  return { tarjetas: t, flechas: f, vista: vista ? { x: num(vista.x), y: num(vista.y), z: Math.min(2, Math.max(.15, num(vista.z, 1))) } : null };
}

export class Pizarras {
  constructor(datos) { this.datos = datos; this.turno = Promise.resolve(); this.ultimo = new Map(); }
  archivo(canal, id) { if (!ID.test(canal) || !ID.test(id)) throw new Fallo(400, 'Esa pizarra no es válida.'); return path.join(this.datos, canal, `${id}.json`); }

  async leer(canal, id, notas) {
    const f = this.archivo(canal.id, id); let t;
    try { t = await fsp.readFile(f, 'utf8'); }
    catch (e) {
      if (e.code !== 'ENOENT') throw e;
      if (id === 'shorts') return this.guardar(canal.id, id, { ...await siembra(notas), version: 0 });
      if (id !== 'ideas') throw new Fallo(404, 'No encuentro esa pizarra.');
      return this.guardar(canal.id, id, { tarjetas: [], flechas: [], vista: null, version: 0 });
    }
    try { return JSON.parse(t); } catch { throw new Fallo(500, `La pizarra está dañada. No la he tocado; hay copias en ${path.join(this.datos, canal.id, 'copias')}`); }
  }

  /** Una detrás de otra, para que dos guardados seguidos no se pisen. */
  guardar(canal, id, cuerpo) {
    const f = this.archivo(canal, id), limpia = revisar(cuerpo);
    const hace = async () => {
      let antes = null; try { antes = await fsp.readFile(f, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      let version = 0, video, ciclo; if (antes !== null) { try { ({ version = 0, video, ciclo } = JSON.parse(antes)); } catch { throw new Fallo(500, 'La pizarra guardada está dañada. No la he tocado.'); } }
      const u = this.ultimo.get(f), mia = u && u.cliente === cuerpo.cliente;
      if (mia && cuerpo.orden <= u.orden) return { ...limpia, version }; // llega tarde: ya hay algo más nuevo de la misma ventana
      if (version !== (cuerpo.version || 0) && !mia) throw new Fallo(409, 'Esta pizarra se ha cambiado en otra ventana.');
      await fsp.mkdir(path.join(this.datos, canal, 'copias'), { recursive: true });
      if (antes !== null) await this.copiaDelDia(canal, id, antes);
      const nueva = { version: version + 1, ...(video ? { video } : {}), ...(ciclo ? { ciclo } : {}), ...limpia };
      await escribir(f, JSON.stringify(nueva, null, 1));
      if (cuerpo.cliente) this.ultimo.set(f, { cliente: cuerpo.cliente, orden: cuerpo.orden || 0 });
      return nueva;
    };
    const r = this.turno.then(hace); this.turno = r.catch(() => {}); return r;
  }

  /** los datos del vídeo de una pizarra (nombre, publicado…) o el ciclo de la de shorts: los cambia solo el servidor, sin tocar las tarjetas */
  ficha(canal, id, hace, campo = 'video') {
    const f = this.archivo(canal, id), r = this.turno.then(async () => { let p; try { p = JSON.parse(await fsp.readFile(f, 'utf8')); } catch { throw new Fallo(404, 'No encuentro esa pizarra.'); } p[campo] = hace(p[campo]); await escribir(f, JSON.stringify(p, null, 1)); });
    this.turno = r.catch(() => {}); return r;
  }

  async copiaDelDia(canal, id, texto) {
    const dir = path.join(this.datos, canal, 'copias'), f = path.join(dir, `${id} ${new Date().toLocaleDateString('sv')}.json`);
    try { await fsp.writeFile(f, texto, { flag: 'wx' }); } catch (e) { if (e.code === 'EEXIST') return; throw e; }
    const mias = (await fsp.readdir(dir)).filter(n => n.startsWith(id + ' ') && /^\d{4}-\d\d-\d\d\.json$/.test(n.slice(id.length + 1))).sort();
    for (const n of mias.slice(0, -COPIAS)) await fsp.rm(path.join(dir, n), { force: true });
  }
}
