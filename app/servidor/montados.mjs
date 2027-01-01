// Los vídeos montados: un short o un vídeo largo editado por detrás a partir de un resultado aprobado (.scratch/beagu/montados.md).
// Claude propone los trozos, Beagu Studio pone los segundos exactos y monta los shorts, y ffmpeg monta el borrador de los largos.
// Todo se queda en datos/<canal>/montados/<tarjeta>/ hasta que el usuario pulsa «Exportar».
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Fallo, escribir, leer, listar, recetaDeFabrica } from './notas.mjs';
import { conTope } from './disco.mjs';
import { mata, pideConector } from './conector.mjs';
import { trozosDe } from './pelicula.mjs';
import { cambiosDeNota, diFavoritos, diTodo, enNota, favoritosDe, montarCon, poda, sinNumeros, sinUsar, usado } from './montaje.mjs';
import { abreDavinci } from './davinci.mjs';
import { cifrasDe } from './ruta.mjs';
import { enPedido } from './estudios.mjs';
import { RECETAS, TOPE_EXPORTA, esGrabado, videoGrabado } from '../comun/beagu.mjs';

const AQUI = import.meta.dirname, GUARDA = { corto: 3, largo: 4 }, ID = /^[\w-]{1,60}$/;
const hoy = () => new Date().toLocaleDateString('sv'), texto = description => ({ type: 'string', description }), numero = description => ({ type: 'number', description });
const marco = { encuadre: { type: 'string', enum: ['recorte', 'entero'], description: '«recorte» llena la pantalla vertical con un trozo del plano (por defecto). «entero» lo deja pequeño, con el fondo borroso, y queda pobre: solo si recortado no se entiende nada.' }, x: numero('Con «recorte»: qué parte del ancho queda en el centro, de 0 (izquierda) a 1 (derecha). Míralo en los fotogramas.') };
const PLANO = { plano: texto('Un plano por su nombre: "173@180".'), seg: numero('Con «plano»: cuántos segundos usar.'), clip: texto('En vez de plano: el bruto, con «de» y «a». O un audio de la voz en off, por su nombre, sin «de» ni «a» para usarlo entero.'), de: numero('Segundo del bruto en que empieza.'), a: numero('Segundo del bruto en que acaba.') };
const CORTO = { type: 'object', additionalProperties: false, required: ['trozos', 'subtitulos', 'mensaje'], properties: {
  trozos: { type: 'array', minItems: 1, maxItems: 14, description: 'Lo que se ve, en orden.', items: { type: 'object', additionalProperties: false, properties: { ...PLANO, frase: texto('Con «clip»: lo que dice {{autor}}, copiado tal cual de lo grabado, para usar justo ese trozo.'), ...marco, seguir: { type: 'boolean', description: 'true: el encuadre sigue a quien sale si se mueve.' }, rotulo: texto('Texto en pantalla mientras dura este trozo. 6 palabras como mucho. Entre asteriscos, la palabra que se resalta: «¿Cruzarías este *puente*?».'), encima: { type: 'array', maxItems: 6, description: 'Planos que tapan la imagen mientras se oye este trozo. Con la voz en off son lo único que se ve: pon los que hagan falta para llegar al final, cada uno con el segundo «en» en que se dice lo que enseña.', items: { type: 'object', additionalProperties: false, properties: { ...PLANO, ...marco, en: numero('En qué segundo de este trozo aparece.') } } } } } },
  subtitulos: { type: 'boolean', description: 'true si lo que se dice se entiende y viene a cuento.' }, pausas: { type: 'boolean', description: 'false para no quitar los silencios. En planos sin voz, false.' },
  mensaje: texto('Una o dos frases para {{autor}}: qué ha quedado y qué tiene que mirar. Sin nombres técnicos.') } };
const VISTO = { type: 'object', additionalProperties: false, required: ['cosas'], properties: { cosas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['n', 'se_ve'], properties: { n: numero('El número de la cosa.'), se_ve: { type: 'boolean', description: 'true solo si la distingues sin ninguna duda en alguna de sus fotos. Si podría ser una piedra, un arbusto o una sombra, false.' }, foto: { type: 'string', description: 'La foto en la que mejor se ve: "1b".' }, x: numero('El centro, de izquierda a derecha, de 0 a 100, según la regla amarilla.'), y: numero('El centro, de arriba abajo, de 0 a 100.'), ancho: numero('Cuánto ocupa a lo ancho, de 0 a 100.'), alto: numero('Cuánto ocupa a lo alto, de 0 a 100.') } } } } };
/** quita los trozos que no se encuentran («Trozo 3: …», «Trozo 2, encima: …») */
function podaCorto(p, errores) {
  const fuera = new Set(), sin = new Set(); for (const e of errores) { const m = /^Trozo (\d+)(, encima)?:/.exec(e); if (m) (m[2] ? sin : fuera).add(m[1] - 1); }
  let quitados = 0; const tramos = p.tramos.map((t, i) => (sin.has(i) && t.encima && !fuera.has(i) ? (quitados++, { ...t, encima: undefined }) : t)).filter((_, i) => !fuera.has(i) || (quitados++, false)); return { propuesta: { ...p, tramos }, quitados };
}
const deCorto = ({ trozos, mensaje: _, ...d }) => ({ ...d, tramos: trozos }), slug = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '');
const sinTitulo = t => t.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();

export class Montados {
  constructor({ datos, beagu, charlas, pizarras, avisa, estudios }) { Object.assign(this, { datos, beagu, charlas, pizarras, avisa, estudios }); charlas.montados = this; }
  dir(canal, id = '') { if (id && !ID.test(id)) throw new Fallo(400, 'Ese vídeo no es válido.'); return path.join(this.datos, canal.id, 'montados', id); }
  async ficha(canal, id) { try { return JSON.parse(await fsp.readFile(path.join(this.dir(canal, id), 'montaje.json'), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
  async guarda(canal, m) { const d = this.dir(canal, m.id); await fsp.mkdir(d, { recursive: true }); await escribir(path.join(d, 'montaje.json'), JSON.stringify(m, null, 1)); this.avisa('montados', { canal: canal.id }); }
  /** lo que la pantalla necesita saber de cada vídeo montado */
  async lista(canal) {
    const ids = await fsp.readdir(this.dir(canal)).catch(() => []), l = await Promise.all(ids.filter(i => ID.test(i)).map(i => this.ficha(canal, i).catch(() => null)));
    return Promise.all(l.filter(Boolean).map(async m => {
      const { id, tipo, titulo, video, vista, huella, exportado, versiones } = m, largo = tipo === 'largo' && this.beagu.esta(canal), fav = largo ? favoritosDe(await this.beagu.grabado(canal, `beagu:${video}`).catch(() => null)) : []; if (largo) this.completa(canal, m).catch(e => console.error('Al mirar qué planos salen:', e.message));
      return { id, tipo, titulo, video, vista, huella, exportado, ...(largo ? { alli: await this.beagu.elegido(canal, video) } : {}), versiones: versiones.map(({ propuesta: p, usa, ...v }) => ({ ...v, ...(largo && p?.ganchos ? { ganchos: p.ganchos.map((h, i) => ({ id: 'ABC'[i], titulo: h.titulo })) } : {}), ...(usa && fav.length ? { favoritos: { n: fav.length, faltan: sinUsar(fav, usa).length } } : {}) })) };
    }));
  }
  /** a las versiones de antes les falta saber qué planos salen en ellas: se mira una vez */
  async completa(canal, m) {
    const v = m.versiones.find(x => x.n === m.vista), k = `${m.id}.${m.vista}`; if (!v || v.usa || this.charlas.trabajo || (this.mirados ||= new Set()).has(k)) return; this.mirados.add(k); const f = path.join(this.dir(canal, m.id), `mira-v${v.n}.json`);
    try { await escribir(f, JSON.stringify({ video: m.video, propuesta: v.propuesta, cifras: m.cifras })); const g = await this.beagu.largo(canal, f, v.arranque), ya = await this.ficha(canal, m.id), w = ya?.versiones.find(x => x.n === v.n); if (w && !w.usa && !this.charlas.trabajo) { w.usa = usado(g.tramos); await this.guarda(canal, ya); } } finally { await fsp.rm(f, { force: true }); }
  }
  /** borra los vídeos que ya no están en ninguna pizarra desde hace dos semanas (lo exportado no se toca) */
  async limpia(canal) {
    const ids = await fsp.readdir(this.dir(canal)).catch(() => []); if (!ids.length) return; const base = path.join(this.datos, canal.id), usados = new Set();
    for (const n of await fsp.readdir(base)) if (/^(ideas|shorts|v-[\w-]+)\.json$/.test(n)) { const p = JSON.parse(await fsp.readFile(path.join(base, n), 'utf8')); for (const t of p.tarjetas) if (t.clase === 'montado') usados.add(t.id); } // si una pizarra no se puede leer, no se borra nada
    for (const id of ids) if (ID.test(id) && !usados.has(id) && Date.now() - (await fsp.stat(this.dir(canal, id))).mtimeMs > 14 * 864e5) await fsp.rm(this.dir(canal, id), { recursive: true, force: true });
  }
  archivo(canal, id, v) { if (!/^v\d{1,4}\.mp4$/.test(v)) throw new Fallo(400, 'Ese vídeo no es válido.'); return path.join(this.dir(canal, id), v); }
  de(m) { const v = m?.versiones.find(x => x.n === m.vista); if (!v) throw new Fallo(409, 'Todavía no hay ningún vídeo montado aquí.'); return v; }

  /** el resultado aprobado del que sale, y de qué brutos */
  async origen(ch, id, video) {
    const p = await this.pizarras.leer(ch.canal, ch.i, ch.canal.notas), c = p.tarjetas.find(t => t.id === id && t.clase === 'montado'), r = c && p.tarjetas.find(t => t.id === c.de); if (!r) throw new Fallo(404, 'No encuentro el guion de este vídeo en la pizarra.');
    if (r.estado !== 'ok') throw new Fallo(409, 'Aprueba primero el guion.');
    const suyos = p.flechas.filter(f => f[1] === r.encargo).map(f => p.tarjetas.find(t => t.id === f[0])).filter(t => t && esGrabado(t.nota)).map(t => videoGrabado(t.nota));
    return { r, tipo: r.tipo === 'montaje' ? 'largo' : 'corto', video: video || suyos[0] || null };
  }
  /** monta la primera versión, o la vuelve a hacer desde el guion */
  async monta(ch, id, { video, arranque } = {}) {
    const o = await this.origen(ch, id, video), antes = await this.ficha(ch.canal, id); if (!this.beagu.esta(ch.canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador, y sin él no puedo montar vídeos.');
    if (o.tipo === 'corto' && !o.video) throw new Fallo(409, 'Dime de qué vídeo son los brutos.');
    const nota = await leer(ch.canal.notas, o.r.nota), m = antes || { id, tipo: o.tipo, titulo: nota.titulo.replace(/^\d{4}-\d\d-\d\d /, ''), versiones: [], vista: null, sesion: null }; m.huella = nota.huella; if (o.video) m.video = o.video;
    this.trabaja(ch, m, o.tipo === 'corto' ? 'Montar el short' : 'Montar el vídeo', (llama, t, paso) => (o.tipo === 'corto' ? this.corto(ch, m, nota, null, llama, t, paso) : this.largo(ch, m, { de: this.beagu.archivo(ch.canal, o.r.id), arranque }, llama, t, paso)));
  }
  /** otra versión con lo que el usuario pide cambiar */
  async cambia(ch, id, pedido) {
    const x = String(pedido || '').trim().slice(0, 4000); if (!x) throw new Fallo(400, 'Escribe qué quieres cambiar.'); const m = await this.ficha(ch.canal, id), v = this.de(m); if (!this.beagu.esta(ch.canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador, y sin él no puedo montar vídeos.');
    const { r } = await this.origen(ch, id), nota = await leer(ch.canal.notas, r.nota).catch(() => ({ texto: '' })); this.charlas.libre(); await this.estudios.apunta(ch.canal, m, x).catch(e => console.error('Al apuntar el cambio:', e.message));
    this.trabaja(ch, m, x, (llama, t, paso) => (m.tipo === 'corto' ? this.corto(ch, m, nota, { v, pedido: x }, llama, t, paso) : this.cambiaLargo(ch, m, { v, pedido: x }, llama, t, paso)));
  }
  trabaja(ch, m, dice, hace) { this.charlas.libre(); this.charlas.di(ch, { de: 'yo', texto: dice }); this.charlas.empieza(ch, 'montar', null, async (llama, t, paso) => { const mensaje = await hace(llama, t, paso); this.charlas.di(ch, { de: 'claude', texto: mensaje, montado: m.id }); }, { montado: m.id }); }
  /** apunta la versión nueva cuando el vídeo ya está entero; las más viejas se borran */
  async nueva(ch, m, { base, ...datos }, archivo) {
    const n = Math.max(0, ...m.versiones.map(v => v.n)) + 1; await fsp.rename(archivo, this.archivo(ch.canal, m.id, `v${n}.mp4`));
    m.versiones.push({ n, hecho: Date.now(), ...datos }); m.vista = n; const sobran = m.versiones.slice(0, -GUARDA[m.tipo]).filter(v => v.n !== m.exportado?.n && v.n !== base); m.versiones = m.versiones.filter(v => !sobran.includes(v));
    await this.guarda(ch.canal, m); for (const v of sobran) await fsp.rm(this.archivo(ch.canal, m.id, `v${v.n}.mp4`), { force: true });
  }
  /** Beagu Studio comprueba cada trozo; lo que no encuentra, Claude lo corrige una vez y, si sigue mal, se quita */
  async cuadra({ ch, m, llama, s, esquema, de, prueba, quita }) {
    let p = de(s.datos), r = await prueba(p), quitados = 0;
    if (r.errores.length || r.pegados?.length || r.cifrasMal?.length) { s = await llama({ esquema, conHerramientas: false, sesion: s.sesion, texto: `${r.errores.length ? `Beagu Studio no puede usar estos trozos:\n- ${r.errores.join('\n- ')}\n\nCorrígelos copiando los planos y las frases tal como salen en lo grabado` : `Hay que arreglar esto:\n- ${[...(r.pegados || []), ...(r.cifrasMal || [])].slice(0, 25).join('\n- ')}\n\nCámbialos`}, deja igual lo demás y devuélvelo entero otra vez. En «mensaje», cuenta cómo ha quedado todo lo que pidió {{autor}}, no esta corrección.` }); p = de(s.datos); r = await prueba(p); }
    for (let i = 0; r.errores.length && i < 3; i++) { const q = quita(p, r.errores); if (!q.quitados) break; quitados += q.quitados; p = q.propuesta; r = await prueba(p); }
    if (r.errores.length) throw new Fallo(502, 'Claude no ha conseguido cuadrar el montaje con lo que has grabado. Prueba otra vez.');
    return { s, p, r, quitados };
  }

  /* ---------- shorts ---------- */
  async receta(canal) { const n = (await listar(canal.notas)).find(x => x.tipo === 'receta' && x.titulo === RECETAS.corto); return sinTitulo((n ? await leer(canal.notas, n.ruta) : await recetaDeFabrica(canal.notas, RECETAS.corto, path.join(AQUI, '..', 'recetas', 'corto.md'))).texto); }
  /** un fotograma de cada plano de lo grabado, para que Claude sepa qué se ve antes de proponer nada */
  async vistas(canal, videos, paso, { por: POR = 36, cols = 6, w = 256, h = 144 } = {}) {
    const out = []; if (!videos.length) return out; const dir = this.dir(canal), app = `vistas-${Date.now().toString(36)}`;
    for (const v of videos.slice(0, 3)) {
      let [l] = await this.beagu.fotos(canal, v, null) || []; if (!l?.length) continue; const caben = POR * Math.floor(9 / Math.min(3, videos.length)); if (l.length > caben) { const vale = new Set(l.map((x, i) => [i, x.fav ? 1e6 : x.dur]).sort((a, b) => b[1] - a[1]).slice(0, caben).map(x => x[0])); l = l.filter((_, i) => vale.has(i)); }
      for (let i = 0; i < l.length; i += POR) { const salida = path.join(dir, `${app}-${out.length}.jpg`), r = await paso('Mirando lo que has grabado', () => this.ffmpeg(canal, 'hoja', { fotos: l.slice(i, i + POR), salida, cols, w, h })).catch(e => { if (e.codigo === 499) throw e; return null; }); if (r) out.push({ tipo: 'image/jpeg', datos: (await fsp.readFile(salida)).toString('base64') }); await fsp.rm(salida, { force: true }); }
    } return out;
  }
  /** los vídeos de paso de la voz en off, cuando ya no hacen falta */
  async sinVoces(d) { for (const x of await fsp.readdir(d).catch(() => [])) if (/^voz-/.test(x)) await fsp.rm(path.join(d, x), { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
  async hojas(canal, m, g, nota, paso) {
    if (g.corto) return this.vistas(canal, [m.video], paso, { por: 12, cols: 6, w: 270, h: 480 }); // el guion de un short suelto se escribe antes de grabar y no cita brutos: se miran todos
    const cita = g.brutos.map(b => ({ c: b.corto, i: nota.search(new RegExp(`(?<![\\w:.,])${b.corto}(?![\\w:])`)) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i).slice(0, 4).map(x => x.c); if (!cita.length) return [];
    const l = await this.beagu.fotos(canal, m.video, cita) || [], out = [];
    for (const [i, fotos] of l.entries()) { const salida = path.join(this.dir(canal, m.id), `hoja-${i}.jpg`); const r = await paso('Mirando lo que has grabado', () => this.ffmpeg(canal, 'hoja', { fotos, salida })).catch(e => { if (e.codigo === 499) throw e; return null; }); if (r) out.push({ tipo: 'image/jpeg', datos: (await fsp.readFile(salida)).toString('base64') }); await fsp.rm(salida, { force: true }); }
    return out;
  }
  async corto(ch, m, nota, cambio, llama, t, paso) {
    const canal = ch.canal, d = this.dir(canal, m.id), app = this.beagu.app(canal), f = path.join(d, 'propuesta.json'); await fsp.mkdir(d, { recursive: true });
    paso('Leyendo lo que has grabado'); await this.beagu.alDia(canal, true); const g = await this.beagu.grabado(canal, `beagu:${m.video}`), imagenes = await this.hojas(canal, m, g, nota.texto, paso), receta = await this.receta(canal), sabe = await this.estudios.aprendido(canal, 'shorts');
    const falta = (g.voces || []).filter(x => x.nuevo || x.sinOir).map(x => x.nombre); if (falta.length) throw new Fallo(409, `Falta escuchar ${falta.length === 1 ? 'este audio' : 'estos audios'} de tu voz en off: ${falta.join(', ')}. Ve a Brutos, elige «${m.video}», pulsa «Buscar vídeos nuevos» y luego «Escucharlos ahora».`);
    const off = (g.voces || []).some(x => x.texto) ? '\n\nEste short lleva voz en off, grabada aparte: está en «Voz en off», en lo grabado. Úsala: manda ella y los planos van encima, cada uno cuando se dice lo que enseña. Ordena los audios como pide el guion, por lo que dicen y no por su nombre. Si una frase del guion no está grabada, no la inventes: pon un plano con su sonido y lo importante en un rótulo, y dilo en «mensaje». Las cifras de los rótulos, las que se ven en los fotogramas o las que se dicen; si no coinciden entre ellas, dilo.' : '';
    const todo = `<guion_aprobado>\n${sinTitulo(nota.texto)}\n</guion_aprobado>\n\n<lo_grabado>\n${g.conPausas || g.texto}\n</lo_grabado>\n\n<receta>\n${receta}\n</receta>${enPedido(sabe)}${imagenes.length ? '\n\nLas imágenes son fotogramas de los brutos. Cada uno lleva encima el nombre de su plano y el minuto.' : ''}${off}`;
    const orden = cambio ? `Este es el montaje de ahora:\n${JSON.stringify(cambio.v.propuesta)}\n\n{{autor}} pide este cambio: «${cambio.pedido}»\n\nDevuelve el montaje entero con ese cambio, y deja igual lo demás.${enPedido(sabe)}` : 'Monta este short: elige los trozos exactos, el encuadre y los rótulos. No necesitas permiso: hazlo ya.';
    const pide = { esquema: CORTO, conHerramientas: false, imagenes }; paso(cambio ? 'Pensando el cambio' : 'Eligiendo los trozos'); let s;
    try { if (!cambio || !m.sesion || !m.pausas) throw { sinSesion: true }; // los montajes de antes no saben dónde están las pausas: se les vuelve a dar todo
      s = await llama({ esquema: CORTO, conHerramientas: false, sesion: m.sesion, texto: orden }); } catch (x) { if (!x.sinSesion) throw x; s = await llama({ ...pide, texto: `${todo}\n\n${orden}` }); }
    const prueba = async p => { await this.sinVoces(d); return this.beagu.prueba(canal, f, m.video, p, 'corto', { titulo: m.titulo }); }, mira = { ch, m, llama, esquema: CORTO, de: deCorto, prueba, quita: podaCorto };
    let c = await this.cuadra({ ...mira, s }), quitados = c.quitados;
    const conector = (dice, que, args, shorts) => paso(dice, () => pideConector({ app, videos: canal.videos, shorts, que, args }));
    // Claude mira cómo queda antes de montarlo, y lo corrige si hace falta
    const ve = await conector('Mirando cómo queda', 'ver_short', { guion: c.r.guion }, d);
    if (ve.imagenes.length) {
      paso('Repasando el encuadre'); const s2 = await llama({ esquema: CORTO, conHerramientas: false, sesion: c.s.sesion, imagenes: ve.imagenes, texto: `Así queda, un fotograma por momento, con su segundo en la esquina. En rojo, lo que tapan los botones de YouTube: el rótulo de arriba puede estar ahí.\n\n${ve.texto.slice(0, 2500)}\n\nSi está bien, devuelve el mismo montaje. Si alguien sale cortado, si un plano sale pequeño con el fondo borroso y se puede recortar, si no enseña lo que dice su rótulo o si algo no se entiende, corrígelo.` });
      c = await this.cuadra({ ...mira, s: s2 }); quitados += c.quitados;
    }
    const tmp = path.join(d, 'nuevo'); await fsp.rm(tmp, { recursive: true, force: true }); await fsp.mkdir(tmp);
    try {
      const r = await conector('Montando el short', 'montar_short', { guion: c.r.guion, revision: 'minima' }, tmp), v = (await fsp.readdir(tmp)).find(x => /\.mp4$/i.test(x)); if (!v) throw new Fallo(502, 'Beagu Studio no ha dejado ningún vídeo.'); if (t.parado) throw new Fallo(499, 'Parado');
      m.sesion = c.s.sesion; m.pausas = true; const dur = Number(/([\d,]+) s en \d+ tramos/.exec(r.texto)?.[1].replace(',', '.')) || c.r.dur;
      await this.nueva(ch, m, { dur, propuesta: c.p, ...(cambio ? { pedido: cambio.pedido } : {}), avisos: [...(quitados ? [`He quitado ${quitados === 1 ? 'un trozo que no encontraba' : `${quitados} trozos que no encontraba`} en lo grabado.`] : []), ...c.r.avisos.filter(a => /privado|repites|trozo que elegiste/.test(a))] }, path.join(tmp, v));
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); await fsp.rm(f, { force: true }); await this.sinVoces(d); }
    return c.s.datos.mensaje;
  }

  /* ---------- vídeos largos ---------- */
  ffmpeg(canal, que, plan, alPaso = () => {}) {
    const f = path.join(path.dirname(plan.salida), `plan-${que}.json`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(plan));
    const p = spawn(process.execPath, [path.join(AQUI, 'pelicula.mjs'), que, this.beagu.app(canal), f], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), alSalir = () => mata(p); process.once('exit', alSalir); let corte = null, mal = '', resto = '', r = null;
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { resto += d; const l = resto.split('\n'); resto = l.pop(); for (const x of l) try { const m = JSON.parse(x); if (m.fin) r = m.fin; else alPaso(m.t); } catch { /* a medias */ } }); p.stderr.on('data', d => { mal = (mal + d).slice(-1500); });
    const fin = new Promise((si, no) => { p.on('error', e => { mal += e.message; }); p.on('close', () => { process.off('exit', alSalir); fs.rmSync(f, { force: true }); if (corte) return no(corte); if (r) return si(r); console.error(new Date().toISOString(), 'ffmpeg:', mal.trim()); no(new Fallo(502, 'No he podido montar el vídeo. Mira si está conectado el disco de los vídeos y prueba otra vez.')); }); });
    return { fin, para: () => { corte = new Fallo(499, 'Parado'); mata(p); } };
  }
  /** lo que hay para montar este vídeo, sin las canciones del anterior */
  async recursos(canal, video) {
    const ids = await fsp.readdir(this.dir(canal)).catch(() => []), otros = (await Promise.all(ids.filter(i => ID.test(i)).map(i => this.ficha(canal, i).catch(() => null)))).filter(m => m?.tipo === 'largo' && m.video !== video).flatMap(m => { const v = m.versiones.at(-1); return v?.musica?.length ? [{ cuando: v.hecho, canciones: v.musica.map(x => x.nombre) }] : []; });
    return this.estudios.recursos(canal, video, otros);
  }
  /** Busca lo que hay que señalar: Claude lo mira dos veces, de lejos y de cerca, y luego se sigue por la imagen. Lo que no se ve claro no se señala. -> avisos */
  async senala(canal, m, g, T, llama, paso) {
    const todo = T.flatMap(x => (x.busca || []).map(b => ({ ...b, x, clave: `${b.clip}@${b.de.toFixed(1)}+${b.dur.toFixed(1)}:${b.que.toLowerCase()}` }))); m.senales ||= {}; const L = todo.filter(b => m.senales[b.clave] === undefined).slice(0, 6), dir = this.dir(canal, m.id);
    if (L.length && llama) {
      const fotos = async (l, dice) => { await paso(dice, () => this.ffmpeg(canal, 'mira', { carpeta: g.carpeta, fotos: l, salida: path.join(dir, 'mira.jpg') })); return Promise.all(l.map(async f => { const d = (await fsp.readFile(f.f)).toString('base64'); await fsp.rm(f.f, { force: true }); return { tipo: 'image/jpeg', datos: d }; })); }, regla = 'Cada foto lleva una regla amarilla de 0 a 100 en los bordes de arriba y de la izquierda.', entre = (v, a, b) => Math.min(b, Math.max(a, v));
      const A = L.flatMap((b, i) => ['a', 'b', 'c'].map((k, j) => ({ n: `${i + 1}${k}`, i, clip: b.clip, t: b.de + b.dur * [.08, .5, .92][j], f: path.join(dir, `mira-${i}${k}.jpg`) }))), va = await fotos(A, 'Buscando lo que hay que señalar'); paso('Buscando lo que hay que señalar');
      const s = await llama({ esquema: VISTO, conHerramientas: false, imagenes: va, texto: `Son fotogramas de un vídeo de montaña, tres de cada plano y en este orden: ${A.map(a => a.n).join(', ')}. ${regla}\n\nEn cada plano hay que encontrar una cosa para rodearla con un círculo:\n${L.map((b, i) => `${i + 1}. ${b.que} (fotos ${i + 1}a, ${i + 1}b y ${i + 1}c)`).join('\n')}\n\nSi no la ves clara, dilo: es mejor no señalar nada que señalar mal.` });
      const cerca = L.map((b, i) => { const c = s.datos.cosas.find(q => q.n === i + 1), a = c?.se_ve && A.find(q => q.n === String(c.foto || '').trim() || (q.i === i && !c.foto)); if (!a || a.i !== i || ![c.x, c.y].every(Number.isFinite)) return null; const an = Math.round(entre((c.ancho || 5) * 19.2 * 5, 480, 960) / 2) * 2, al = Math.round(an * 9 / 32) * 2, x = Math.round(entre(c.x * 19.2 - an / 2, 0, 1920 - an)), y = Math.round(entre(c.y * 10.8 - al / 2, 0, 1080 - al)); return { ...b, i, t: a.t, caja: [x, y, an, al] }; }), Q = cerca.filter(Boolean); let P = [];
      if (Q.length) {
        const vb = await fotos(Q.map(q => ({ clip: q.clip, t: q.t, caja: q.caja, f: path.join(dir, `mira-${q.i}z.jpg`) })), 'Mirándolo de cerca'); paso('Mirándolo de cerca');
        const z = await llama({ esquema: VISTO, conHerramientas: false, imagenes: vb, texto: `Son ampliaciones de fotogramas de un vídeo de montaña. ${regla}\n\nEn cada una tendría que verse esto, y hay que rodearlo con un círculo:\n${Q.map(q => `${q.i + 1}. ${q.que}`).join('\n')}\n\nCompruébalo otra vez y da su sitio exacto en la ampliación. Si no es lo que dice, o no estás seguro, «se_ve» es false.` });
        P = Q.flatMap(q => { const c = z.datos.cosas.find(k => k.n === q.i + 1); if (!c?.se_ve || ![c.x, c.y].every(Number.isFinite)) return []; const e = q.caja[2] / 100, f = q.caja[3] / 100; return [{ i: q.i, clip: q.clip, de: q.de, dur: q.dur, t: q.t, x: q.caja[0] + c.x * e, y: q.caja[1] + c.y * f, w: Math.max(20, (c.ancho || 10) * e), h: Math.max(20, (c.alto || 10) * f) }]; });
      }
      const r = P.length ? (await paso('Siguiéndolo por la imagen', () => this.ffmpeg(canal, 'persigue', { carpeta: g.carpeta, cosas: P, salida: path.join(dir, 'mira.jpg') }))) : []; L.forEach((b, i) => { const k = P.findIndex(p => p.i === i), q = k < 0 ? null : r[k]; m.senales[b.clave] = q ? { ...q, w: Math.round(entre(P[k].w * 1.7, 110, 620)), h: Math.round(entre(P[k].h * 1.7, 90, 520)) } : null; });
    }
    const no = []; for (const b of todo) { const q = m.senales[b.clave]; if (q) (b.x.senal ||= []).push({ tipo: 'senal', que: b.que, en: b.en + q.en, dur: q.dur, w: q.w, h: q.h, pista: q.pista }); else no.push(b.que); }
    for (const k of Object.keys(m.senales)) if (!todo.some(b => b.clave === k) && Object.keys(m.senales).length > 40) delete m.senales[k]; return no.length ? [`No he puesto el círculo en ${no.map(q => `«${q}»`).join(' ni en ')}: no lo veo claro.`] : [];
  }
  async largo(ch, m, { de, arranque, pedido, mensaje, base }, llama, t, paso) {
    const canal = ch.canal, d = this.dir(canal, m.id), salida = path.join(d, 'nuevo.mp4'); paso('Leyendo el guion de montaje'); const g = await this.beagu.largo(canal, de, arranque), hay = await this.recursos(canal, g.video), T = trozosDe(g.tramos); m.video = g.video;
    try {
      const avisos = [...g.avisos, ...await this.senala(canal, m, g, T, llama, paso).catch(e => { if (e.codigo === 499) throw e; console.error('Al señalar:', e.message); return []; })];
      const { dur, musica, sinPintar } = await paso('Montando el vídeo', () => this.ffmpeg(canal, 'monta', { carpeta: g.carpeta, trozos: T, paleta: hay.paleta, canciones: hay.todas, niveles: hay.niveles, salida }, x => paso(x))); const { propuesta, cifras } = JSON.parse(await fsp.readFile(de, 'utf8'));
      if (sinPintar) avisos.push('Algún rótulo no ha salido con tu marca. Prueba a montarlo otra vez.'); m.cifras = [...new Set([...(m.cifras || []), ...(cifras || [])])].slice(-400);
      await this.nueva(ch, m, { base, dur, propuesta, arranque: g.arranque, usa: usado(g.tramos), ...(pedido ? { pedido } : {}), ...(musica?.length ? { musica } : {}), avisos }, salida);
    } finally { await fsp.rm(salida, { force: true }).catch(() => {}); }
    return mensaje || `Ya tienes el borrador montado, con el arranque «${g.ganchos.find(h => h.id === g.arranque)?.titulo || 'primero'}».`;
  }
  /** `orden`: lo que se le explica a Claude, si no basta con el pedido; `exige`: los favoritos que tienen que salir */
  async cambiaLargo(ch, m, { v, pedido, orden: explica, exige = [] }, llama, t, paso) {
    const canal = ch.canal, f = path.join(this.dir(canal, m.id), 'propuesta.json'), hay = await this.recursos(canal, m.video), esquema = structuredClone(montarCon(hay)), cifras = [...(m.cifras || []), ...cifrasDe(pedido)]; esquema.properties.arranque = { type: 'string', enum: ['A', 'B', 'C'], description: 'Con qué arranque se monta ahora. El mismo de antes, salvo que {{autor}} pida otro.' }; esquema.required = [...esquema.required, 'arranque'];
    paso('Leyendo lo que has grabado'); await this.beagu.alDia(canal, true); const g = await this.beagu.grabado(canal, `beagu:${m.video}`), alli = await this.beagu.elegido(canal, m.video), nombre = k => v.propuesta.ganchos['ABC'.indexOf(k)]?.titulo || '', fav = favoritosDe(g), ya = v.usa ? fav.filter(x => !sinUsar([x], v.usa).length) : []; paso('Pensando el cambio');
    const orden = `Este es el guion de montaje de ahora. El vídeo se ha montado con el arranque ${v.arranque || 'A'}, «${nombre(v.arranque || 'A')}» (los ganchos son A, B y C, en orden).${alli ? ` En Beagu Studio, {{autor}} tiene elegido «${alli.titulo}»: si dice que ha elegido otro arranque, es ese.` : ''}\n${JSON.stringify(v.propuesta)}\n\n${explica || `{{autor}} lo ha visto y pide este cambio: «${pedido}»`}\n\nDevuelve el guion de montaje entero con ese cambio, y deja igual todo lo demás, también los otros arranques.${ya.length ? ` Estos planos son favoritos suyos y ya salen: no los quites, salvo que lo pida: ${ya.map(x => x.id).join(', ')}.` : ''}${enPedido(await this.estudios.aprendido(canal, 'largos'))}${diTodo(hay)}`; let s;
    try { if (!m.sesion || !m.pausas) throw { sinSesion: true }; s = await llama({ esquema, conHerramientas: false, sesion: m.sesion, texto: orden }); } catch (x) { if (!x.sinSesion) throw x; s = await llama({ esquema, conHerramientas: false, texto: `<lo_grabado>\n${g.conPausas || g.texto}\n</lo_grabado>\n\n${orden}` }); }
    // vale el arranque que dice la primera vez, y se sigue por su nombre: si se cae un gancho que no cuadra, las letras se corren
    const titulo = sinNumeros(s.datos).ganchos['ABC'.indexOf(s.datos.arranque)]?.titulo, letra = s.datos.arranque, elige = p => { const i = p.ganchos.findIndex(x => x.titulo === titulo); return i >= 0 ? 'ABC'[i] : p.ganchos['ABC'.indexOf(letra)] ? letra : v.arranque || 'A'; }, faltan = (r, k) => sinUsar(exige, usado([...(r.guion.ganchos.find(h => h.id === k) || r.guion.ganchos[0]).tramos, ...r.guion.bloques.flatMap(b => b.tramos)]));
    const { p, s: fin, r, quitados } = await this.cuadra({ ch, m, llama, s, esquema, de: ({ mensaje: _, arranque: __, ...x }) => sinNumeros(x), prueba: async x => { const q = await this.beagu.prueba(canal, f, m.video, x, 'prueba', { cifras }), no = q.errores.length ? [] : faltan(q, elige(x)); return no.length ? { ...q, pegados: [`Estos favoritos siguen sin salir al menos dos segundos, y tienen que salir todos:\n${diFavoritos(no)}`, ...(q.pegados || [])] } : q; }, quita: poda }); if (t.parado) throw new Fallo(499, 'Parado');
    const arranque = elige(p), no = faltan(r, arranque), dice = `${fin.datos.mensaje}${quitados ? ` He quitado ${quitados === 1 ? 'un trozo que no encontraba' : `${quitados} trozos que no encontraba`}.` : ''}${no.length ? ` No he conseguido meter ${no.length === 1 ? 'un favorito' : `${no.length} favoritos`}: ${no.map(x => `${x.corto} (${Math.floor(x.de / 60)}:${String(Math.floor(x.de % 60)).padStart(2, '0')})`).join(', ')}.` : ''}`;
    m.sesion = fin.sesion; m.pausas = true; await escribir(f, JSON.stringify({ video: m.video, propuesta: p, cifras })); try { return await this.largo(ch, m, { de: f, arranque, pedido, base: v.n, mensaje: dice }, llama, t, paso); } finally { await fsp.rm(f, { force: true }); }
  }
  async paraCambiar(ch, id) { const m = await this.ficha(ch.canal, id), v = this.de(m); if (m.tipo !== 'largo') throw new Fallo(400, 'Eso es solo para los vídeos largos.'); if (!this.beagu.esta(ch.canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador, y sin él no puedo montar vídeos.'); return { m, v }; }
  /** la misma versión, empezando con otro arranque. No hace falta Claude */
  async arranca(ch, id, arranque) {
    const { m, v } = await this.paraCambiar(ch, id), h = v.propuesta.ganchos['ABC'.indexOf(arranque)]; if (!arranque || !h) throw new Fallo(400, 'Ese arranque no está en este vídeo.'); if (arranque === v.arranque) throw new Fallo(409, 'Ya empieza con ese arranque.'); const f = path.join(this.dir(ch.canal, id), 'propuesta.json');
    this.trabaja(ch, m, `Empezar con «${h.titulo}»`, async (llama, t, paso) => { await escribir(f, JSON.stringify({ video: m.video, propuesta: v.propuesta, cifras: m.cifras })); try { return await this.largo(ch, m, { de: f, arranque, base: v.n, pedido: `empieza con ${h.titulo}`, mensaje: `Ahora empieza con «${h.titulo}». Lo demás sigue igual.` }, llama, t, paso); } finally { await fsp.rm(f, { force: true }); } });
  }
  /** mete los planos que el usuario ha marcado como favoritos en Beagu Studio y que aún no salen */
  async favoritos(ch, id) {
    const { m, v } = await this.paraCambiar(ch, id), canal = ch.canal; await this.beagu.alDia(canal, true); let usa = v.usa; if (!usa) { const f = path.join(this.dir(canal, id), 'mira.json'); try { await escribir(f, JSON.stringify({ video: m.video, propuesta: v.propuesta, cifras: m.cifras })); usa = usado((await this.beagu.largo(canal, f, v.arranque)).tramos); } finally { await fsp.rm(f, { force: true }); } }
    const l = sinUsar(favoritosDe(await this.beagu.grabado(canal, `beagu:${m.video}`)), usa); if (!l.length) throw new Fallo(409, 'Todos tus favoritos salen ya en esta versión.');
    const orden = `{{autor}} ha marcado como favoritos estos planos, que aún no salen en el vídeo. Tienen que salir todos, sí o sí:\n${diFavoritos(l)}\n\nPon cada uno donde le toque, según cuándo y dónde se grabó: en el bloque de ese momento o, si no hay ninguno, en uno nuevo. De cada plano, su mejor parte: al menos dos segundos y, si habla, la frase entera. Los que van seguidos en el mismo bruto son una misma escena: júntalos para que se entienda. No quites nada para hacer sitio, aunque el vídeo se alargue.`;
    this.trabaja(ch, m, l.length === 1 ? 'Mete el favorito que falta' : `Mete los ${l.length} favoritos que faltan`, (llama, t, paso) => this.cambiaLargo(ch, m, { v: { ...v, usa }, pedido: 'mete mis favoritos', orden, exige: l }, llama, t, paso));
  }
  /** aplica al vídeo lo que el usuario ha cambiado a mano en la nota del guion */
  async nota(ch, id) {
    const { m, v } = await this.paraCambiar(ch, id), canal = ch.canal, { r } = await this.origen(ch, id), nota = await leer(canal.notas, r.nota), o = JSON.parse(await fsp.readFile(this.beagu.archivo(canal, r.id), 'utf8')), f = path.join(this.dir(canal, id), 'mira.json'); let q; try { q = await this.beagu.prueba(canal, f, o.video, o.propuesta, 'prueba', { cifras: o.cifras }); } finally { await fsp.rm(f, { force: true }); }
    const { quita, pon } = q.errores.length ? { quita: [], pon: [] } : cambiosDeNota(enNota(q.guion, o.propuesta), sinTitulo(nota.texto)); if (!quita.length && !pon.length) { m.huella = nota.huella; await this.guarda(canal, m); throw new Fallo(409, 'No encuentro ningún cambio del guion en la nota. Escribe aquí qué cambiarías.'); }
    const corta = l => l.slice(0, 80).map(x => `  ${x.slice(0, 400)}`).join('\n') || '  (nada)', orden = `{{autor}} ha cambiado a mano la nota del guion, la de la primera versión. Ha quitado estas líneas:\n${corta(quita)}\n\nY ha puesto estas:\n${corta(pon)}\n\nAplica al guion de ahora lo que quiere decir con eso, sin deshacer los cambios que ya había pedido después. Si ha puesto el primero otro arranque, o su nombre, es que quiere empezar con ese: dilo en «arranque».`;
    m.huella = nota.huella; this.trabaja(ch, m, 'Aplica lo que he cambiado en la nota', (llama, t, paso) => this.cambiaLargo(ch, m, { v, pedido: 'lo cambiado en la nota', orden }, llama, t, paso));
  }
  /** los arranques entre los que se puede elegir */
  async arranques(canal, rid) { const { ganchos, elegido } = await this.beagu.largo(canal, this.beagu.archivo(canal, rid)); return { ganchos, elegido }; }

  /* ---------- qué hacer con él ---------- */
  async ve(canal, id, n) { const m = await this.ficha(canal, id); if (!m?.versiones.some(v => v.n === n)) throw new Fallo(404, 'Esa versión ya no está.'); m.vista = n; await this.guarda(canal, m); }
  /** lo copia a la carpeta del canal. Es lo único que sale de aquí */
  async exporta(canal, id) {
    const m = await this.ficha(canal, id), v = this.de(m), corto = m.tipo === 'corto', carpeta = corto ? 'Shorts' : path.join(m.video, '03 Final'), nombre = corto ? `${hoy().slice(0, 7)}_${slug(m.titulo) || 'short'}_short.mp4` : `${m.video} · montaje.mp4`;
    const ruta = await conTope(15 * 60000, 'guarda', canal.videos, this.archivo(canal, id, `v${v.n}.mp4`), carpeta, nombre); if (!ruta) throw new Fallo(502, 'No he podido guardarlo. Mira si está conectado el disco de los vídeos y si tiene sitio.');
    m.exportado = { ruta, fecha: hoy(), n: v.n }; await this.guarda(canal, m); this.avisa('lista', { canal: canal.id }); return { ruta };
  }
  /** lo deja en Beagu Studio como un proyecto con todos los cortes. Cada vez con otro nombre: allí nunca se pisa lo que el usuario haya retocado */
  async retoca(ch, id, ventana) {
    const m = await this.ficha(ch.canal, id), v = this.de(m), canal = ch.canal, app = this.beagu.app(canal), f = path.join(this.dir(canal, id), 'propuesta.json'), corto = m.tipo === 'corto', veces = (v.enBeagu || 0) + 1, nombre = `${m.titulo.slice(0, 60)} · v${v.n}${veces > 1 ? ` (${veces})` : ''}`; if (!this.beagu.esta(canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador.');
    this.charlas.libre(); this.charlas.di(ch, { de: 'yo', texto: corto ? 'Retocar el short en el editor' : 'Terminar el vídeo en el editor' });
    this.charlas.empieza(ch, 'preparar', null, async (_, t, paso) => {
      const conector = (que, args) => paso('Creando el proyecto en el editor', () => pideConector({ app, videos: canal.videos, que, args: { ...args, nombre, carpeta: 'Pizarra' } })); let mas = '';
      try {
        if (corto) { const r = await this.beagu.prueba(canal, f, m.video, v.propuesta, 'corto', { titulo: m.titulo }); if (r.errores.length) throw new Fallo(409, 'Los brutos han cambiado y hay trozos que ya no se encuentran. Vuelve a montarlo.'); await conector('crear_short_proyecto', { guion: { ...r.guion, nombre: slug(m.titulo) || 'short' } }); }
        else {
          await escribir(f, JSON.stringify({ video: m.video, propuesta: v.propuesta, cifras: m.cifras })); const g = await this.beagu.largo(canal, f, v.arranque), medios = path.join(app, 'medios'), hay = await this.recursos(canal, m.video), T = trozosDe(g.tramos); await this.senala(canal, m, g, T, null, paso);
          const r = await paso('Preparando los vídeos', () => this.ffmpeg(canal, 'proyecto', { carpeta: g.carpeta, trozos: T, paleta: hay.paleta, canciones: hay.todas, niveles: hay.niveles, medios, salida: f }, x => paso(x))).finally(async () => { for (const x of await fsp.readdir(medios).catch(() => [])) if (/^pizarra-[0-9a-f]+\.parte\.mp4$/.test(x)) await fsp.rm(path.join(medios, x), { force: true }).catch(() => {}); });
          await conector('crear_animacion', { escena: r.escena }); if (r.pausas) mas = ` Tenía más cortes de los que admite, así que he dejado ${r.pausas === 1 ? 'una pausa corta' : `${r.pausas} pausas cortas`} sin quitar.`; if (r.pintados) mas += ` ${r.editables ? `Puedes cambiar el texto de ${r.editables === 1 ? 'un rótulo' : `${r.editables} rótulos`}; ${r.pintados === 1 ? 'otro va' : `los otros ${r.pintados} van`} como vídeo, porque no caben más piezas.` : 'Los rótulos van como vídeo, porque no caben más piezas.'}`;
        }
      } finally { await fsp.rm(f, { force: true }); if (corto) await this.sinVoces(this.dir(canal, id)); }
      if (t.parado) throw new Fallo(499, 'Parado'); const ya = await this.ficha(canal, id), w = ya?.versiones.find(x => x.n === v.n); if (w) { w.enBeagu = veces; await this.guarda(canal, ya); }
      await this.beagu.abre(canal, ventana, 'motion').catch(() => {}); this.charlas.di(ch, { de: 'claude', texto: `Ya está en el editor: «${nombre}», en la carpeta «Pizarra» de «Mis animaciones». Si allí sale un aviso abajo, pulsa «Abrir». Lo que cambies allí no se ve aquí.${v.dur > TOPE_EXPORTA ? ' Se exporta desde allí, pero no lo he probado con vídeos de más de 20 minutos. Si falla, termínalo en DaVinci.' : ' Se exporta desde allí.'}${mas}` });
    }, { montado: id });
  }
  /** un vídeo largo se termina en DaVinci: se prepara con todo lo que lleva el borrador, sin tocar el guion de Beagu Studio, y se abre DaVinci. Los rótulos y el mapa se quedan en «07 Overlays» de su carpeta */
  async davinci(ch, id) {
    const m = await this.ficha(ch.canal, id), v = this.de(m), canal = ch.canal, d = this.dir(canal, id), f = path.join(d, 'davinci.json'); if (m.tipo === 'corto') throw new Fallo(400, 'Los shorts no se terminan en DaVinci.'); if (!this.beagu.esta(canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador.');
    this.charlas.libre(); this.charlas.di(ch, { de: 'yo', texto: 'Terminar el vídeo en DaVinci' });
    this.charlas.empieza(ch, 'preparar', null, async (_, t, paso) => {
      let r, destino; try {
        await escribir(f, JSON.stringify({ video: m.video, propuesta: v.propuesta, cifras: m.cifras })); const g = await this.beagu.largo(canal, f, v.arranque), hay = await this.recursos(canal, m.video), T = trozosDe(g.tramos); await this.senala(canal, m, g, T, null, paso);
        const titulo = `${m.titulo.slice(0, 60)} · v${v.n}`; destino = path.join(path.dirname(g.carpeta), '07 Overlays', `${m.titulo.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Montaje'} v${v.n}`);
        r = await paso('Preparando el montaje', () => this.ffmpeg(canal, 'davinci', { carpeta: g.carpeta, titulo, tramos: g.tramos, trozos: T, paleta: hay.paleta, canciones: hay.todas, niveles: hay.niveles, destino, otio: path.join(d, `v${v.n}.otio`), salida: f }, x => paso(x)));
      } finally { await fsp.rm(f, { force: true }); if (destino) for (const x of await fsp.readdir(destino).catch(() => [])) if (x.endsWith('.mov.haciendo')) await fsp.rm(path.join(destino, x), { force: true }).catch(() => {}); }
      if (t.parado) throw new Fallo(499, 'Parado'); const abierto = await abreDavinci(), ya = await this.ficha(canal, id), w = ya?.versiones.find(x => x.n === v.n); if (w) { w.davinci = { ...r, hecho: new Date().toISOString() }; await this.guarda(canal, ya); }
      this.charlas.di(ch, { de: 'claude', texto: `Ya está preparado para DaVinci${abierto === 'abriendo' ? ', y lo estoy abriendo' : ''}. Lleva también tus rótulos, el mapa, la música y los efectos. En la tarjeta del vídeo tienes lo que hay que pulsar allí.` });
    }, { montado: id });
  }
}
