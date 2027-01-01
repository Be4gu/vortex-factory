// Cada vídeo: su pizarra, su nota, su carpeta y en qué punto está.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Fallo, crear, escribir, leer } from './notas.mjs';
import { NOMBRE, disco } from './disco.mjs';
import { baseDe, comoEsta, ultimo } from '../comun/base.mjs';
import { GENERALES } from '../comun/beagu.mjs';

const CADA = Number(process.env.PIZARRA_DISCO_CADA || 15000); // cada cuánto se vuelve a mirar el disco
const hoy = () => new Date().toLocaleDateString('sv');
const limpio = t => String(t ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
const slug = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 55);
const RECETAS = [GENERALES.guion, GENERALES.revision];

/** el apartado «## 2. Título» de una nota de ideas */
export function apartado(texto, k, titulo) {
  const l = texto.split(/\r?\n/), nivel = x => /^(#{1,6})\s/.exec(x)?.[1].length || 0, llano = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let i = l.findIndex(x => nivel(x) && new RegExp(`^#+\\s*(?:idea\\s*)?${k + 1}\\s*[.)·:-]`, 'i').test(x)); if (i < 0) i = l.findIndex(x => nivel(x) > 1 && llano(x).includes(llano(titulo))); if (i < 0) return '';
  const n = nivel(l[i]); let j = i + 1; while (j < l.length && !(nivel(l[j]) && nivel(l[j]) <= n)) j++;
  return l.slice(i + 1, j).join('\n').replace(/\n\s*---\s*$/, '').trim();
}

export class Videos {
  constructor({ datos, pizarras, avisa, beagu }) { Object.assign(this, { datos, pizarras, avisa, beagu }); this.visto = new Map(); this.turno = Promise.resolve(); }

  /** lo que hay en el disco de los vídeos: { listo, videos }. Si no contesta, lo último que se vio. */
  async mira(canal, yaMismo = false) {
    const v = this.visto.get(canal.id); if (v?.busca) return v.busca; if (v && !yaMismo && Date.now() - v.cuando < CADA) return v.hay;
    const f = path.join(this.datos, canal.id, 'disco.json');
    const busca = (async () => {
      const videos = await disco('mira', canal.videos); let hay;
      if (videos) { hay = { listo: true, videos }; await fsp.mkdir(path.dirname(f), { recursive: true }); await escribir(f, JSON.stringify(videos)).catch(() => {}); }
      else hay = { listo: false, videos: await fsp.readFile(f, 'utf8').then(JSON.parse).catch(() => []) };
      this.visto.set(canal.id, { cuando: Date.now(), hay }); return hay;
    })();
    this.visto.set(canal.id, { ...v, busca }); return busca;
  }

  async lista(canal) {
    const [hay, nombres, enBeagu] = await Promise.all([this.mira(canal), fsp.readdir(path.join(this.datos, canal.id)).catch(() => []), this.beagu.estados(canal)]), de = new Map(hay.videos.map(v => [v.nombre.toLowerCase(), v])), videos = [];
    for (const n of nombres) {
      const id = /^(v-[\w-]+)\.json$/.exec(n)?.[1]; if (!id) continue;
      let p; try { p = JSON.parse(await fsp.readFile(path.join(this.datos, canal.id, n), 'utf8')); } catch { continue; } if (!p.video) continue;
      const d = de.get(p.video.nombre.toLowerCase()); de.delete(p.video.nombre.toLowerCase());
      const guion = p.tarjetas.some(t => t.clase === 'resultado' && t.estado === 'ok' && (t.tipo === 'guion' || (!t.tipo && t.nota.startsWith('Guiones/'))));
      const beagu = enBeagu.get(p.video.nombre.toLowerCase()) || enBeagu.get('');
      videos.push({ id, nombre: p.video.nombre, idea: p.video.idea, ...(beagu ? { beagu } : {}), carpeta: !!d, estado: p.video.publicado ? 'publicado' : d?.montado ? 'montado' : d?.grabado ? 'grabado' : guion ? 'guion' : 'idea' });
    }
    const orden = (a, b) => b.nombre.localeCompare(a.nombre, 'es');
    return { canal: canal.id, disco: hay.listo, raiz: canal.videos, videos: videos.sort(orden), sueltas: [...de.values()].map(v => ({ nombre: v.nombre, estado: v.montado ? 'montado' : v.grabado ? 'grabado' : 'idea' })).sort(orden) };
  }

  /** Crea la pizarra de un vídeo, desde una idea aprobada o para una carpeta que ya existe. Nada de lo que ya hay se borra ni se cambia. */
  crear(canal, o) { const r = this.turno.then(() => this.crea(canal, o)); this.turno = r.catch(() => {}); return r; }
  async crea(canal, { nombre, idea, nuevo }) {
    const n = limpio(nombre); if (!NOMBRE.test(n) || n.length > 90) throw new Fallo(400, 'El nombre tiene que ser como «2027-01 Ropa impermeable».');
    const id = 'v-' + slug(n), f = this.pizarras.archivo(canal.id, id); if (await fsp.access(f).then(() => true, () => false)) throw new Fallo(409, 'Ya hay una pizarra para un vídeo con ese nombre.');
    const notas = new Map((await this.beagu.todas(canal)).map(x => [x.ruta, x])), recetas = RECETAS.map(t => [...notas.values()].find(x => x.tipo === 'receta' && x.titulo === t)), tarjetas = [], flechas = [], tema = n.slice(8);
    recetas.forEach((r, i) => { if (r) tarjetas.push({ id: ['r-guion', 'r-espectador'][i], clase: 'receta', nota: r.ruta, x: 0, y: 300 + i * 290, w: 320 }); });
    if (idea) {
      const ideas = await this.pizarras.leer(canal, 'ideas', canal.notas), r = ideas.tarjetas.find(t => t.id === idea.de), i = r?.ideas?.[idea.k]; if (i?.estado !== 'ok') throw new Fallo(409, 'Esa idea ya no está aprobada.');
      if ((await this.lista(canal)).videos.some(v => v.idea?.de === idea.de && v.idea.k === idea.k)) throw new Fallo(409, 'Esa idea ya tiene su vídeo.');
      const texto = notas.has(r.nota) ? apartado((await leer(canal.notas, r.nota)).texto, idea.k, i.titulo) : '', origen = r.nota.split('/').pop().replace(/\.md$/i, '');
      const nota = await crear(canal.notas, 'Ideas', tema, `---\ntipo: idea-video\nestado: pendiente\ncarpeta: ${JSON.stringify(n)}\nsale_de: "[[${origen}]]"\nfecha: ${hoy()}\n---\n\n# ${i.titulo}\n\n${texto ? texto + '\n\n' : ''}Sale de [[${origen}]], idea ${idea.k + 1}.\n`);
      tarjetas.unshift({ id: 'idea', clase: 'material', nota, x: 0, y: 0, w: 320 });
      this.traeGuion({ ideas, idea, titulo: i.titulo, tarjetas, flechas, notas: new Map([...notas, ...(await this.beagu.todas(canal)).map(x => [x.ruta, x])]), viejas: notas });
    }
    else if (nuevo) { // ya está grabado: no sale de ninguna idea
      const nota = await crear(canal.notas, 'Vídeos', tema, `---\ntipo: video\nestado: grabado\npublicado: no\ncarpeta: ${JSON.stringify(n)}\nfecha: ${hoy()}\n---\n\n# ${tema}\n\n## Resumen\n\n\n## Momentos clave\n1. \n\n## Datos\n- Sitio: \n- Distancia y desnivel: \n- Fecha de grabación: \n`);
      tarjetas.unshift({ id: 'video', clase: 'material', nota, x: 0, y: 0, w: 320 });
    }
    await this.pizarras.guardar(canal.id, id, { tarjetas, flechas, vista: null, version: 0 }); await this.pizarras.ficha(canal.id, id, () => ({ nombre: n, creado: hoy(), ...(idea ? { idea: { de: idea.de, k: idea.k } } : {}) }));
    const c = await this.carpeta(canal, id); this.avisa('lista', { canal: canal.id }); return { id, ...c };
  }

  /** Si la idea ya tenía guion en la pizarra de ideas, se copia con lo que salió de él. Allí se queda como está. */
  traeGuion({ ideas, idea, titulo, tarjetas, flechas, notas, viejas }) {
    const primero = ideas.tarjetas.find(t => t.clase === 'encargo' && t.idea?.de === idea.de && t.idea.k === idea.k), hay = new Set(tarjetas.map(t => t.id)), guion = tarjetas.find(t => t.id === 'r-guion');
    if (!primero) { tarjetas.push({ id: 'e-guion', clase: 'encargo', titulo: `Guion: ${titulo}`, texto: '', x: 470, y: 0, w: 320 }); flechas.push(['idea', 'e-guion']); if (guion) flechas.push(['r-guion', 'e-guion']); return; }
    const van = new Set([primero.id]); for (let antes = -1; antes !== van.size;) { antes = van.size; for (const t of ideas.tarjetas) if (t.encargo && van.has(t.encargo)) van.add(t.id); for (const [a, b] of ideas.flechas) if (van.has(a)) van.add(b); }
    van.delete(idea.de); const dx = 470 - primero.x, dy = -primero.y, otra = new Map([[idea.de, 'idea']]), alDia = new Set();
    for (const t of ideas.tarjetas) { // las recetas y el material que usan esos encargos también vienen
      if (van.has(t.id) || t.id === idea.de || !ideas.flechas.some(([a, b]) => a === t.id && van.has(b)) || t.clase === 'resultado') continue;
      const ya = tarjetas.find(x => x.nota === t.nota); if (ya) otra.set(t.id, ya.id); else { const id = hay.has(t.id) ? t.id + '-2' : t.id; otra.set(t.id, id); hay.add(id); tarjetas.push({ ...structuredClone(t), id, x: 0, y: 900 + 290 * tarjetas.filter(x => x.x === 0 && x.y >= 900).length }); }
    }
    for (const t of ideas.tarjetas) if (van.has(t.id)) { const c = structuredClone(t); delete c.idea; c.x += dx; c.y += dy; if (t.clase === 'resultado' && !comoEsta(ideas, t, viejas).desfasado && ultimo(ideas, t.encargo)?.id === t.id) alDia.add(t.id); tarjetas.push(c); }
    for (const [a, b] of ideas.flechas) if (van.has(b)) { const x = van.has(a) ? a : otra.get(a); if (x && !flechas.some(f => f[0] === x && f[1] === b)) flechas.push([x, b]); }
    const p = { tarjetas, flechas }; for (const t of tarjetas) if (alDia.has(t.id) && t.base) t.base = baseDe(p, tarjetas.find(e => e.id === t.encargo), notas).base;
  }

  async carpeta(canal, id) {
    const { nombre } = (await this.pizarras.leer(canal, id, canal.notas)).video || {}; if (!nombre) throw new Fallo(404, 'No encuentro ese vídeo.');
    const r = await disco('crea', canal.videos, nombre); await this.mira(canal, true); this.avisa('lista', { canal: canal.id }); return { carpeta: !!r, existia: !!r?.existia };
  }
  async publica(canal, id, si) { await this.pizarras.ficha(canal.id, id, v => { const x = { ...v }; if (si) x.publicado = hoy(); else delete x.publicado; return x; }); this.avisa('lista', { canal: canal.id }); }
}
