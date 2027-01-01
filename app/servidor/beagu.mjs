// Lo que Beagu Studio sabe de cada vídeo: qué se ha grabado, su guion de montaje y la revisión del final (docs/adr/0003).
// Lo lee con el propio código de Beagu Studio, sin que esté abierto, en un programa aparte y con tiempo límite.
// Lo único que escribe allí es el guion de montaje, y solo cuando el usuario lo pide. Si Beagu Studio no está o falla, la pizarra sigue igual.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { conAutor } from './autor.mjs';
import { Fallo, escribir, listar } from './notas.mjs';
import { esGrabado, minutos, rutaGrabado, videoGrabado } from '../comun/beagu.mjs';
import { afina, detector, diPegado, pausaEntre, repara, vozDeVarios } from './voz.mjs';
import { cifrasDe, encadena, puntoDe, rutaGrabada, sinRespaldo } from './ruta.mjs';

const YO = fileURLToPath(import.meta.url), E = process.env;
const mmss = t => { const n = Math.max(0, Math.round(t)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const s1 = t => String(Math.round(t * 10) / 10).replace('.', ',');

/* ---------- dentro del programa aparte: usa el código de Beagu Studio ---------- */
const deBeagu = app => { const r = createRequire(path.join(app, 'servidor', 'brutos.cjs')); return { C: r('./canal.cjs'), B: r('./brutos.cjs'), G: r('./guion.cjs'), R: r('./revisar.cjs'), F: r('./ffmpeg.cjs'), V: fs.existsSync(path.join(app, 'servidor', 'voz.cjs')) ? r('./voz.cjs') : null }; };
/** los vídeos largos y los shorts sueltos que tienen su carpeta en «Shorts» (un Beagu Studio de antes no los conoce) */
const todosDe = (C, raiz) => [...C.listarVideos(raiz), ...(C.listarShorts?.(raiz) || [])], brutosDe = (C, v) => (v.corto ? v.ruta : path.join(v.ruta, C.SUBCARPETAS.brutos));
const videoDe = (C, raiz, nombre) => { const v = todosDe(C, raiz).find(x => x.nombre === nombre); if (!v) throw new Error('No está ese vídeo.'); return v; };
const llana = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ]/g, '');
/** ¿son el mismo guion de montaje, aunque allí se haya elegido arranque o quitado algún trozo? */
const mismo = (a, b) => { const s = g => JSON.stringify([g.ganchos, g.bloques].map(l => (l || []).map(x => x.tramos.filter(t => !t.puesto).map(t => [t.clip, t.texto || t.trozos])))); return s(a) === s(b); }; // por lo que se dice: los segundos se afinan con el tiempo
/** lo que el usuario ha quitado o elegido en Beagu Studio, llevado al guion de ahora (los dos dicen lo mismo, pero el de aquí puede traer otros rótulos, transiciones o mapas) */
const comoAlli = (alli, g) => { const x = structuredClone(g); x.elegido = alli.elegido ?? null; const suyos = l => l.filter(t => !t.puesto); (alli.bloques || []).forEach((b, i) => { const m = suyos(x.bloques[i].tramos); suyos(b.tramos).forEach((t, j) => { if (t.fuera) m[j].fuera = true; }); }); return x; }; // los «puestos» son trozos elegidos que mete Beagu Studio por su cuenta
const fichaDe = ({ C, B }, v) => B.fichaDe(brutosDe(C, v)).id;
/** la ficha con la voz en off entre sus brutos, para buscar en ella las frases igual que en los demás */
const conVoz = f => (f.audios?.length ? { ...f, clips: [...f.clips, ...f.audios.filter(a => a.transcrito).map(a => ({ nombre: a.nombre, corto: a.nombre, dur: a.dur, transcrito: true, voz: true }))] } : f);
/** La voz en off, hecha vídeo, para que Beagu Studio la monte como cualquier otro bruto. Encima van los planos, que la tapan entera; debajo se ponen fotos fijas de esos mismos planos, porque al
 *  redondear a fotogramas se puede colar uno de debajo en un corte, y en negro se vería un parpadeo. `ratos`: [{ hasta (segundo del audio), video, de, a, x }] */
async function vozConFondo({ F }, audio, salida, ratos) {
  const { ffmpeg } = F.findFfmpeg(), tmp = fs.mkdtempSync(path.join(path.dirname(salida), 'voz-')), corre = args => new Promise((si, no) => { const p = spawn(ffmpeg, ['-v', 'error', '-y', ...args], { cwd: tmp, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let mal = ''; p.stderr.on('data', d => { mal = (mal + d).slice(-400); }); p.on('error', no); p.on('close', c => (c === 0 ? si() : no(new Error('La voz en off: ' + mal.trim())))); });
  const une = entrada => corre([...entrada, '-i', audio, '-map', '0:v', '-map', '1:a:0', '-shortest', '-r', '60', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', 'todo.mp4']);
  try {
    let en = 0; const l = ratos.flatMap(r => { const d = r.hasta - en; en = r.hasta; return [{ ...r, t: r.de + .02, d: d / 2 }, { ...r, t: r.a - .05, d: d / 2 }]; });
    try {
      await Promise.all(l.map((r, i) => corre(['-ss', Math.max(0, r.t).toFixed(3), '-i', r.video, '-frames:v', '1', '-vf', `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:(iw-1080)*${r.x ?? .5}:(ih-1920)/2,setsar=1`, '-update', '1', `${i}.png`])));
      fs.writeFileSync(path.join(tmp, 'lista.txt'), l.map((r, i) => `file '${i}.png'\nduration ${(i === l.length - 1 ? r.d + 1 : r.d).toFixed(3)}\n`).join('') + `file '${l.length - 1}.png'\n`); await une(['-f', 'concat', '-safe', '0', '-i', 'lista.txt']);
    } catch { await une(['-f', 'lavfi', '-i', 'color=c=black:s=1080x1920:r=60']); } // sin las fotos se monta igual
    fs.renameSync(path.join(tmp, 'todo.mp4'), salida);
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}

/** los ratos con voz de unos brutos y sus palabras en su sitio: clip -> { voz, palabras }. Sin el detector de voz, nada: todo sigue como lo diga Beagu Studio */
async function oye({ B, F }, app, f, clips) {
  const m = new Map(); if (!E.PIZARRA_VOZ || !detector(app)) return m; const con = [...new Set(clips)].filter(c => f.clips.some(k => k.nombre === c && k.transcrito)), v = await vozDeVarios(app, con.map(c => path.join(f.carpeta, c)), F.findFfmpeg().ffmpeg, E.PIZARRA_VOZ);
  for (const c of con) { const x = path.join(f.carpeta, c), voz = v.get(x); if (voz?.length) m.set(c, { voz, palabras: repara(B.transcripcion(app, x).palabras, voz) }); } return m;
}
/** los cortes de un trozo, llevados a un silencio. -> lo que hay que decirle a Claude si no lo hay */
function alSilencio(t, oido, donde, opciones) { const o = t.habla && !t.elegido && oido.get(t.clip); if (!o) return []; const { trozos, pegado } = afina(t.trozos, o.palabras, o.voz, opciones); t.trozos = trozos; t.de = trozos[0][0]; t.a = trozos.at(-1)[1]; t.dur = Math.round(trozos.reduce((s, [a, b]) => s + b - a, 0) * 100) / 100; return pegado ? diPegado(donde, pegado) : []; }
/** lo que se dice en un plano, con un ‖ donde hay un silencio de verdad y se puede cortar */
function conPausas(p, o) {
  const dentro = o.palabras.filter(w => (w.desde + w.hasta) / 2 >= p.de && (w.desde + w.hasta) / 2 < p.a), falsa = w => p.frases.some(f => f.falsa && (w.desde + w.hasta) / 2 >= f.de && (w.desde + w.hasta) / 2 <= f.a); let s = '', mala = false;
  dentro.forEach((w, i) => { const x = falsa(w); if (x !== mala) { s += x ? ' [falsa:' : ']'; mala = x; } s += (i && pausaEntre(dentro[i - 1], w, o.voz) ? ' ‖ ' : ' ') + String(w.texto).trim(); }); return (s + (mala ? ']' : '')).replace(/ ‖ \]/g, '] ‖').trim();
}

/** un plano en una línea, como se lo enseña Beagu Studio a Claude. Lo que puede ser privado no sale. */
function linea(p, o) {
  const donde = `${p.id} ${p.tipo}${p.elegido ? (p.acorta ? ' ★ TROZO ELEGIDO (se puede acortar)' : ' ★ TROZO ELEGIDO (entero)') : p.fav ? ' ★' : ''} ${mmss(p.de)}–${mmss(p.a)} (${s1(p.a - p.de)} s${p.tipo === 'camara' || p.tipo === 'sinhablar' ? '' : `, ${p.camara === 'fijo' ? 'cámara quieta' : p.camara}`}${p.mejor !== undefined ? `, mejor desde ${s1(p.mejor)} s` : ''})`;
  if (p.privado) return p.fav ? `${donde} ⚠ puede ser algo privado y por eso no ves lo que dice, pero {{autor}} lo ha elegido: úsalo, con «plano»` : `${donde} ⚠ puede ser algo privado: no lo uses`;
  if (o && p.frases.length) return `${donde}: ${conPausas(p, o)}`;
  return donde + (p.sinVoz ? ' (sin escuchar)' : p.frases.length ? ': ' + p.frases.map(f => (f.falsa ? `[falsa: ${f.texto}]` : f.texto)).join(' ') : '');
}
function escrito(f, tipos, oido) {
  const L = f.planos.filter(p => !p.fuera), out = [`Lo grabado de «${f.nombre}», según Beagu Studio: ${f.clips.length} brutos (${mmss(f.dur)}) en ${L.length} planos.`,
    ...Object.entries(f.resumen).map(([k, r]) => `- ${tipos[k]} (${k}): ${r.n} planos, ${mmss(r.seg)}`), '',
    'Cada línea es un plano: su nombre (bruto@décimas), el grupo, de qué segundo a qué segundo y lo que dice {{autor}}. ★ es un favorito suyo. [falsa: …] es una toma que repite después: vale la siguiente. Los que no tienen texto no llevan voz, y solo se sabe si la cámara está quieta o se mueve, no qué se ve.' + (oido?.size ? ' ‖ es un silencio de verdad: ahí se puede cortar. Donde no hay ‖, {{autor}} habla de seguido, aunque haya un punto o una coma: si una frase empieza o acaba ahí, se corta a mitad de palabra. Al copiar una frase, no copies el ‖.' : '') + (L.some(p => p.elegido) ? ' TROZO ELEGIDO es un trozo que {{autor}} ha marcado con sus segundos: sale siempre, en el sitio que le toque. Ponlo con «plano» y su nombre tal cual, sin «frase» ni «seg». Si pone «entero», no lo acortes.' : '')];
  if (f.audios?.length) out.push('', '## Voz en off', 'Audios que {{autor}} ha grabado aparte para este vídeo. No tienen imagen. En un short, cada uno es un trozo con «clip» y el nombre del audio (con «frase» si solo quieres una parte), y en «encima», los planos que se ven mientras suena, que tienen que taparlo entero.', ...f.audios.map(a => `${a.nombre} (${s1(a.dur)} s): ${!a.transcrito ? '(sin escuchar)' : !a.frases.length ? '(no se oye voz)' : oido?.get(a.nombre) ? conPausas({ de: 0, a: a.dur + 1, frases: [] }, oido.get(a.nombre)) : a.frases.map(x => x.texto).join(' ')}`));
  let clip = '';
  for (const p of L) { if (p.clip !== clip) { clip = p.clip; const c = f.clips.find(x => x.nombre === clip); out.push('', `## ${c.corto}${c.hora ? ` · ${c.hora}` : ''} · ${mmss(c.dur)} · ${c.h > c.w ? 'vertical' : 'horizontal'}`); } out.push(linea(p, oido?.get(p.clip))); }
  return out.join('\n');
}
/** los subtítulos de un short, de dos en dos palabras y con sus segundos corregidos */
function dePares(ws, voz) {
  const g = []; for (const w of ws) { const u = g.at(-1), a = u?.at(-1); if (u && u.length < 2 && !/[.,;:?!…]$/.test(a.texto) && !pausaEntre(a, w, voz) && `${a.texto} ${w.texto}`.length <= 11) u.push(w); else g.push([w]); }
  return g.map(l => ({ desde: l[0].desde, hasta: Math.max(l[0].desde + .1, l.at(-1).hasta), texto: l.map(w => String(w.texto).trim()).join(' ') }));
}
/** cuatro fotogramas repartidos por la salida: en cada cuarto, el favorito o el plano más largo */
function muestra(f) {
  const L = f.planos.filter(p => !p.fuera && !p.privado), n = Math.min(4, L.length), de = new Map(f.clips.map(c => [c.nombre, c.min]));
  return Array.from({ length: n }, (_, i) => L.slice(Math.floor(i * L.length / n), Math.floor((i + 1) * L.length / n)).reduce((a, b) => (!a || (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || (b.a - b.de) - (a.a - a.de)) > 0 ? b : a, null)).filter(Boolean).map(p => `${de.get(p.clip)}${p.mini}.jpg`);
}
/** la ruta del reloj que hay en la carpeta de un vídeo, con la hora ajustada a la de sus brutos */
const rutaDe = (app, v, f) => rutaGrabada(app, v.ruta, f.clips.map(c => ({ nombre: c.nombre, frases: f.planos.filter(p => p.clip === c.nombre && !p.fuera).flatMap(p => p.frases) })));
/** las cifras que se pueden poner en un rótulo: las de la ruta, las que dice el usuario y las que trae `mas` */
const cifrasBuenas = (f, ruta, mas = []) => [...mas, ...(ruta?.cifras || []), ...cifrasDe(f.planos.flatMap(p => p.frases.map(x => x.texto)).join(' . '))], textoDe = t => [t.rotulo, t.detalle, ...(Array.isArray(t.lista) ? t.lista : [])].filter(Boolean).join(' · ');
const HACE = {
  /** la ruta de un vídeo, para contársela a Claude: { texto, sabeDonde } o null */
  ruta(app, raiz, nombre) { const M = deBeagu(app), v = videoDe(M.C, raiz, nombre), r = rutaDe(app, v, M.B.leer(app, fichaDe(M, v))); return { ruta: r && { texto: r.texto, sabeDonde: r.sabeDonde } }; },
  /** por dónde va cada vídeo, sin leer lo que se dice */
  mira(app, raiz) {
    const M = deBeagu(app), { C, B, R } = M; if (!C.existe(raiz)) return { listo: false };
    const fichas = new Map(B.fichas(app).map(f => [f.id, f]));
    return { listo: true, videos: todosDe(C, raiz).map(v => {
      let brutos = 0; try { brutos = B.videosDe(brutosDe(C, v)).length; } catch { /* sin carpeta de brutos */ }
      const id = fichaDe(M, v), f = fichas.get(id), g = f && B.leerJson(path.join(B.dirDe(app, id), 'guion.json')), fin = v.corto ? null : R.finales(app, path.join(v.ruta, C.SUBCARPETAS.final))[0]; let r = null;
      if (fin?.revisado) try { r = R.informe(app, fin.id).resumen; } catch { /* revisado con otra versión */ }
      return { nombre: v.nombre, ...(v.corto ? { corto: true } : {}), brutos, ficha: f ? id : null, ...(f ? { clips: f.clips, dur: f.dur, sello: B.sello(app, id) } : {}),
        ...(g ? { montaje: { titulo: g.titulo, ganchos: g.ganchos.length, elegido: g.ganchos.find(h => h.id === g.elegido)?.titulo || null, cuando: Math.round(fs.statSync(path.join(B.dirDe(app, id), 'guion.json')).mtimeMs) } } : {}), ...(fin ? { final: { archivo: fin.archivo, revisado: !!r, ...(r ? { arreglar: r.arreglar, mirar: r.mirar } : {}) } } : {}) };
    }).filter(v => v.brutos || v.ficha || v.final) };
  },
  /** lo grabado de un vídeo: para leerlo en la pizarra y para dárselo a Claude */
  async lee(app, raiz, nombre) {
    const M = deBeagu(app), { B, C } = M, v = videoDe(C, raiz, nombre), f = B.leer(app, fichaDe(M, v)), L = f.planos.filter(p => !p.fuera), habla = L.filter(p => B.HABLA.has(p.tipo)).reduce((s, p) => s + p.a - p.de, 0), total = L.reduce((s, p) => s + p.a - p.de, 0);
    const hayVoz = L.some(p => p.frases.length), fav = L.filter(p => p.fav && !p.elegido).length, eleg = L.filter(p => p.elegido).length, sin = f.sinTranscribir.length, F = conVoz(f), oido = await oye(M, app, F, F.clips.map(c => c.nombre)), voces = f.audios || [], nuevas = voces.filter(a => a.nuevo).map(a => a.nombre);
    return { nombre: f.nombre === nombre ? f.nombre : nombre, fecha: f.clips.map(c => c.fecha).filter(Boolean).sort()[0] || '', dur: f.dur, hayVoz, ...(v.corto ? { corto: true } : {}), ...(voces.length ? { voces: voces.map(a => ({ nombre: a.nombre, dur: a.dur, texto: a.frases.map(x => x.texto).join(' '), ...(a.nuevo ? { nuevo: true } : a.transcrito ? {} : { sinOir: true }) })) } : {}), sinEscuchar: sin, minis: muestra(f), texto: escrito(f, B.TIPOS), ...(oido.size ? { conPausas: escrito(f, B.TIPOS, oido) } : {}), tipos: B.TIPOS,
      resumen: [`${f.clips.length} ${f.clips.length === 1 ? 'bruto' : 'brutos'}, ${minutos(f.dur)}.`, hayVoz ? `Hablas ${minutos(habla)}. Sin hablar, ${minutos(total - habla)}.` : '', fav ? `${fav} ${fav === 1 ? 'plano favorito' : 'planos favoritos'}.` : '', eleg ? `${eleg} ${eleg === 1 ? 'trozo elegido' : 'trozos elegidos'}.` : '', sin ? `${sin === 1 ? 'Falta 1 bruto' : `Faltan ${sin} brutos`} por escuchar.` : '', voces.length ? `Voz en off: ${voces.length === 1 ? '1 audio' : `${voces.length} audios`}${nuevas.length ? `, ${nuevas.length === 1 ? '1 nuevo' : `${nuevas.length} nuevos`} sin escuchar` : ''}.` : ''].filter(Boolean).join('\n'),
      brutos: f.clips.map(c => ({ corto: c.corto, hora: c.hora, dur: c.dur, planos: L.filter(p => p.clip === c.nombre).map(p => ({ id: p.id, tipo: p.tipo, de: p.de, a: p.a, mini: `${c.min}${p.mini}.jpg`, ...(p.fav ? { fav: true } : {}), ...(p.elegido ? { elegido: true, ...(p.acorta ? {} : { entero: true }) } : {}), ...(p.sinVoz ? { sinVoz: true } : {}), ...(p.privado ? { privado: p.privado } : { frases: p.frases.map(x => ({ t: x.texto, ...(x.falsa ? { falsa: true } : {}) })) }) })) })).filter(c => c.planos.length) };
  },
  /** comprueba una propuesta de montaje, sin guardar nada: { errores, guion } */
  async prueba(app, raiz, nombre, archivo) {
    const M = deBeagu(app), v = videoDe(M.C, raiz, nombre), id = fichaDe(M, v), { propuesta, cifras } = JSON.parse(fs.readFileSync(archivo, 'utf8')), r = M.G.resolver(app, id, propuesta); if (r.errores.length) return r;
    const de = [...r.guion.ganchos.map(h => ['Gancho «' + h.titulo + '»', h.tramos]), ...r.guion.bloques.map(b => ['Bloque «' + b.titulo + '»', b.tramos])], F = M.B.leer(app, id), oido = await oye(M, app, F, de.flatMap(([, l]) => l.filter(t => t.habla).map(t => t.clip))), vale = cifrasBuenas(F, rutaDe(app, v, F), cifras);
    const cifrasMal = de.flatMap(([d, l]) => l.flatMap((t, i) => { const x = sinRespaldo(textoDe(t.pide || t), vale); return x.length ? [`${d}, tramo ${i + 1}: el rótulo «${t.pide?.rotulo || t.rotulo}» lleva ${x.map(n => String(n).replace('.', ',')).join(' y ')}, que no sale ni de la ruta grabada ni de lo que dice {{autor}}. Pon la cifra buena o quítala.`] : []; }));
    return { ...r, cifrasMal, pegados: de.flatMap(([d, l]) => l.flatMap((t, i) => alSilencio(structuredClone(t), oido, `${d}, tramo ${i + 1}`))) };
  },
  /** los fotogramas de los planos de unos brutos (o de todos, con «null»), sin los privados ni los descartados, para que Claude vea qué enseñan */
  fotos(app, raiz, nombre, brutos) {
    const M = deBeagu(app), f = M.B.leer(app, fichaDe(M, videoDe(M.C, raiz, nombre))), quiere = JSON.parse(brutos), de = new Map(f.clips.map(c => [c.nombre, c.min]));
    if (!quiere) { const l = f.planos.filter(p => !p.fuera && !p.privado); return [l.map(p => ({ f: path.join(app, de.get(p.clip), `${p.mini}.jpg`), nombre: `${p.id} ${mmss(p.de)}`, fav: !!p.fav, dur: p.a - p.de })).filter(x => fs.existsSync(x.f))]; }
    return quiere.map(c => f.planos.filter(p => p.corto === c && !p.fuera && !p.privado).slice(0, 25).map(p => ({ f: path.join(app, de.get(p.clip), `${p.mini}.jpg`), nombre: `${p.id}  ${mmss(p.de)}` })).filter(x => fs.existsSync(x.f))).filter(l => l.length);
  },
  /** el montaje de un short que propone Claude -> el guion que entiende el conector, con los segundos exactos: { errores, avisos, guion, dur } */
  async corto(app, raiz, nombre, archivo) {
    const M = deBeagu(app), { B, G } = M, v = videoDe(M.C, raiz, nombre), f = conVoz(B.leer(app, fichaDe(M, v))), { propuesta: p, titulo } = JSON.parse(fs.readFileSync(archivo, 'utf8')), errores = [], avisos = [], tramos = [], textos = [], apoyo = [], pegados = [], subtitulos = [], cache = new Map(); let dur = 0;
    const tx = n => { if (!cache.has(n)) cache.set(n, B.transcripcion(app, path.join(f.carpeta, n))); return cache.get(n); }, fondos = [], esOff = c => f.clips.some(k => k.nombre === c && k.voz), ruta = c => path.join(f.carpeta, c), marco = x => ({ encuadre: x.encuadre === 'entero' ? 'entero' : 'recorte', ...(Number.isFinite(x.x) ? { x: Math.min(1, Math.max(0, x.x)) } : {}) });
    let sinOir = false; const de = [], privado = t => !f.planos.some(q => q.elegido && q.clip === t.clip && t.de >= q.de - .05 && t.a <= q.a + .05) && f.planos.some(q => q.privado && q.clip === t.clip && Math.min(q.a, t.a) - Math.max(q.de, t.de) > .3);
    // un audio sin más es el audio entero
    const entero = x => { const a = !x.plano && !x.frase && !Number.isFinite(x.de) && f.clips.find(k => k.voz && k.nombre === x.clip); return a ? { ...x, de: 0, a: a.dur } : x; };
    const hechos = p.tramos.map(x => G.resolverTramo(entero(x), f, tx));
    const oido = await oye(M, app, f, hechos.filter(r => r.tramo?.habla).map(r => r.tramo.clip)), pausas = p.pausas !== false;
    p.tramos.forEach((x, k) => {
      const donde = `Trozo ${k + 1}`, r = hechos[k]; if (r.error) return errores.push(`${donde}: ${r.error}.`); if (privado(r.tramo)) return errores.push(`${donde}: ahí puede haber algo privado, usa otro.`);
      const t = r.tramo, esVoz = esOff(t.clip), suyo = esVoz ? path.join(path.dirname(archivo), `voz-${k + 1}-${crypto.randomBytes(4).toString('hex')}.mp4`) : ruta(t.clip), base = tramos.length, cortes = [], o = t.habla && oido.get(t.clip); let u = 0; pegados.push(...alSilencio(t, oido, donde, { pausa: pausas ? .35 : 0 })); avisos.push(...(r.avisos || []).map(a => `${donde}: ${a}`));
      for (const [de, a] of t.trozos) { tramos.push({ video: suyo, desde: de, hasta: a, silencios: pausas && !!t.habla && !o && !t.elegido, ...marco(x), ...(x.seguir && x.encuadre !== 'entero' ? { seguir: true } : {}) }); cortes.push([u, u += a - de]); const pal = o || (esVoz && tx(t.clip)); if (pal) subtitulos.push(...dePares(pal.palabras.filter(w => (w.desde + w.hasta) / 2 >= de && (w.desde + w.hasta) / 2 < a), o?.voz).map(s => ({ ...s, video: suyo }))); else if (t.habla) sinOir = true; }
      de.push({ k, video: suyo, desde: t.trozos[0][0], hasta: t.trozos.at(-1)[1] }); if (x.rotulo?.trim()) textos.push({ texto: x.rotulo.trim().slice(0, 90), video: suyo, desde: t.trozos[0][0], hasta: t.trozos.at(-1)[1], estilo: 'caja', k });
      const capas = []; if (esVoz && !x.encima?.length) errores.push(`${donde}: es voz en off y no tiene imagen. Ponle planos en «encima».`);
      let en = 0; for (const e of x.encima || []) {
        const q = G.resolverTramo(e, f, tx, { apoyo: true }); if (q.error) { errores.push(`${donde}, encima: ${q.error}.`); continue; } if (privado(q.tramo)) { errores.push(`${donde}, encima: ahí puede haber algo privado, usa otro.`); continue; }
        if (esOff(q.tramo.clip)) { errores.push(`${donde}, encima: un audio no tiene imagen.`); continue; }
        let ini = Number.isFinite(e.en) ? Math.max(0, e.en) : en; if (esVoz) { ini = capas.length ? cortes.map(c => c[0]).find(c => Math.abs(c - ini) < .2) ?? ini : 0; if (u - ini < .4 || (capas.length && ini - capas.at(-1).ini < .4)) continue; } // cambia de plano justo donde corta la voz, sin dejar un pellizco
        const largo = Math.min(q.tramo.dur, u - ini); if (largo < .4) continue; en = ini + largo; capas.push({ e, q, ini, largo });
      }
      // debajo de la voz en off no hay imagen: cada plano dura hasta el siguiente, y el último hasta el final, si el bruto da para tanto
      if (esVoz) capas.forEach((c, i) => { const hasta = capas[i + 1]?.ini ?? u, tope = f.clips.find(k => k.nombre === c.q.tramo.clip).dur - .1; c.largo = hasta - c.ini; if (c.largo > tope) errores.push(`${donde}: la voz dura ${s1(u)} segundos y el plano de encima que empieza en el ${s1(c.ini)} solo da para ${s1(tope)}. Añade otro plano o usa uno más largo.`); c.q.tramo.de = Math.max(0, Math.min(c.q.tramo.de, tope - c.largo)); });
      for (const { e, q, ini, largo } of capas) cortes.forEach(([a, b], i) => { const s = Math.max(a, ini), z = Math.min(b, ini + largo); if (z - s > .15) apoyo.push({ video: ruta(q.tramo.clip), desde: q.tramo.de + s - ini, hasta: q.tramo.de + z - ini, sobre: base + i, en: s - a, ...marco(e) }); });
      if (esVoz) { const enAudio = m => { const i = Math.max(0, cortes.findIndex(c => m < c[1] - .01)); return t.trozos[i][0] + m - cortes[i][0]; }; fondos.push([ruta(t.clip), suyo, capas.map((c, i) => ({ hasta: capas[i + 1] ? enAudio(capas[i + 1].ini) : f.clips.find(q => q.nombre === t.clip).dur, video: ruta(c.q.tramo.clip), de: c.q.tramo.de, a: c.q.tramo.de + c.largo, x: marco(c.e).x }))]); }
      dur += u;
    });
    // el montador pone cada rótulo por los segundos del bruto: si dos trozos usan los mismos, salen los dos rótulos a la vez
    for (const r of textos) { for (const o of de) if (o.k !== r.k && o.video === r.video && Math.min(o.hasta, r.hasta) - Math.max(o.desde, r.desde) > .05) { const s = `Los trozos ${Math.min(o.k, r.k) + 1} y ${Math.max(o.k, r.k) + 1} usan los mismos segundos del bruto, y sus rótulos saldrían uno encima de otro. Usa otros segundos en uno de los dos.`; if (!pegados.includes(s)) pegados.push(s); if (o.desde > r.desde + .8) r.hasta = Math.min(r.hasta, o.desde); else if (o.hasta < r.hasta - .8) r.desde = Math.max(r.desde, o.hasta); } delete r.k; }
    // los trozos elegidos salen siempre. En un vídeo largo no: de ahí se saca un short, y sus trozos son para el largo
    if (v.corto && !errores.length) for (const q of f.planos.filter(q => q.elegido)) {
      const visto = [...tramos.map(t => ({ c: t.video, de: t.desde, a: t.hasta })), ...apoyo.map(t => ({ c: t.video, de: t.desde, a: t.hasta }))].filter(t => t.c === ruta(q.clip)).map(t => [Math.max(t.de, q.de), Math.min(t.a, q.a)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
      let s = 0, u = q.de; for (const [a, b] of visto) { if (b > u) { s += b - Math.max(a, u); u = b; } } if (s >= (q.acorta ? Math.min(2, .4 * (q.a - q.de)) : q.a - q.de - .35)) continue;
      pegados.push(`Falta el trozo elegido ${q.id} (${s1(q.a - q.de)} segundos): {{autor}} quiere que salga${q.acorta ? '' : ' entero'}. Ponlo con «plano».`); avisos.push(`No sale entero el trozo que elegiste del bruto ${q.corto}, de ${mmss(q.de)} a ${mmss(q.a)}.`);
    }
    if (!errores.length && dur > 90) errores.push(`Dura ${Math.round(dur)} segundos: déjalo en 30 como mucho.`);
    if (!errores.length) for (const x of fondos) await vozConFondo(M, ...x);
    return { errores, avisos, pegados, dur, guion: { video: tramos[0]?.video, nombre: 'short', tramos, textos, ...(apoyo.length ? { apoyo } : {}), ...(p.subtitulos === false ? { subtitulos: false } : subtitulos.length && !sinOir ? { subtitulos } : {}), publicacion: { titulo: titulo || '' } } };
  },
  /** el guion de montaje entero, con el arranque elegido, para montarlo. Si en Beagu Studio está el mismo, vale lo que el usuario haya quitado o elegido allí */
  async largo(app, raiz, nombre, archivo, arranque) {
    const M = deBeagu(app), { G, B } = M, v = videoDe(M.C, raiz, nombre), id = fichaDe(M, v), { propuesta, cifras } = JSON.parse(fs.readFileSync(archivo, 'utf8')), r = G.resolver(app, id, propuesta), avisos = []; if (r.errores.length) return { errores: r.errores };
    const alli = B.leerJson(G.archivo(app, id)), g = alli && mismo(alli, r.guion) ? comoAlli(alli, r.guion) : r.guion, h = g.ganchos.find(x => x.id === arranque) || g.ganchos.find(x => x.id === g.elegido) || g.ganchos[0];
    // la canción va en el primer trozo del gancho o del bloque que la pide: Beagu Studio no la guarda, así que se mira en lo que pidió Claude
    const con = (l, x, bloque) => { const t = structuredClone(l).filter(q => !q.fuera); if (t[0]) t[0].bloque = bloque; if (t[0] && x?.musica) t[0].musica = x.musica; return t; };
    const F = B.leer(app, id), tramos = [...(h ? con(h.tramos, propuesta.ganchos?.[g.ganchos.indexOf(h)], `Gancho · ${h.titulo}`) : []), ...g.bloques.flatMap((b, i) => con(b.tramos, propuesta.bloques?.[i], b.titulo))], oido = await oye(M, app, F, tramos.filter(t => t.habla).map(t => t.clip)); tramos.forEach(t => alSilencio(t, oido, ''));
    for (let i = 1; i < tramos.length; i++) { const a = tramos[i - 1], b = tramos[i], x = a.trozos.at(-1), y = b.trozos[0]; if (a.clip === b.clip && y[0] < x[1] && y[0] > x[0] && y[1] > x[1]) x[1] = y[0] = Math.round((x[1] + y[0]) * 50) / 100; } // dos frases seguidas del mismo bruto no repiten sonido
    // las palabras que hay que tapar con un pitido, con sus segundos en el bruto
    for (const t of tramos) { const l = new Set((Array.isArray(t.pide?.pitidos) ? t.pide.pitidos : []).flatMap(x => String(x).split(/\s+/)).map(llana).filter(Boolean)); if (!l.size) continue; const W = oido.get(t.clip)?.palabras || B.transcripcion(app, path.join(F.carpeta, t.clip))?.palabras || []; t.tapa = W.filter(w => l.has(llana(w.texto)) && t.trozos.some(([a, b]) => (w.desde + w.hasta) / 2 > a && (w.desde + w.hasta) / 2 < b)).map(w => [Math.max(0, w.desde - .03), Math.min(w.hasta, w.desde + 1.2) + .02]); }
    // los rótulos, solo con cifras que salgan de algún sitio; en los de lugar, el kilómetro y la altitud del reloj; y un mapa por sitio
    const ruta = rutaDe(app, v, F), vale = cifrasBuenas(F, ruta, cifras), mapas = [], deMemoria = [], perdidos = [];
    for (const t of tramos) {
      const p = t.pide || {}; if (t.rotulo && sinRespaldo(textoDe({ ...p, rotulo: t.rotulo }), vale).length) { avisos.push(`He quitado el rótulo «${t.rotulo}»: lleva una cifra que no sale ni de la ruta ni de lo que dices.`); delete t.rotulo; }
      if (t.rotulo && p.clase === 'lugar' && ruta) { const d = ruta.donde(t.clip, t.trozos[0][0]); if (d) t.donde = d; }
      const lugar = String(p.mapa?.lugar || '').trim().slice(0, 60); if (!lugar || mapas.length >= 12 || mapas.at(-1)?.lugar === lugar) continue;
      const suyo = puntoDe(p.mapa), punto = suyo || (mapas.some(m => m.punto === ruta?.punto) ? null : ruta?.punto); if (!punto) { perdidos.push(lugar); continue; } if (suyo && !deMemoria.includes(lugar)) deMemoria.push(lugar);
      mapas.push(t.mapa = { tipo: 'mapa', lugar, zona: String(p.mapa.zona || '').slice(0, 40), punto });
    }
    { let en = 0; const ojo = []; for (const t of tramos) { if (F.planos.some(q => q.privado && q.clip === t.clip && t.trozos.some(([a, b]) => Math.min(b, q.a) - Math.max(a, q.de) > .3))) ojo.push(mmss(en)); en += t.trozos.reduce((s, [a, b]) => s + b - a, 0); } if (ojo.length) avisos.push(`Puede haber algo privado en ${ojo.length === 1 ? 'el minuto' : 'los minutos'} ${ojo.join(', ').replace(/, (?=[^,]*$)/, ' y ')}: míralo antes de publicar.`); }
    encadena(mapas); const y = l => l.map(x => `«${x}»`).join(', ').replace(/, (?=[^,]*$)/, ' y ');
    if (perdidos.length) avisos.push(`No he puesto en el mapa ${y(perdidos)}: no sé dónde está. Dime un pueblo que tenga cerca.`); if (deMemoria.length) avisos.push(`En el mapa he situado ${y(deMemoria)} sin un GPX: mira que el punto esté donde toca.`);
    // dónde se oye hablar, para bajar ahí la música. Sin el detector de voz, en todos los trozos en los que habla
    if (tramos.some(t => t.musica)) { const V = E.PIZARRA_VOZ && detector(app) ? await vozDeVarios(app, tramos.map(t => path.join(F.carpeta, t.clip)), M.F.findFfmpeg().ffmpeg, E.PIZARRA_VOZ) : null; for (const t of tramos) t.voz = V ? (V.get(path.join(F.carpeta, t.clip)) || []).filter(([a, z]) => t.trozos.some(([de, a2]) => z > de && a < a2)) : t.habla ? t.trozos : []; }
    return { errores: [], avisos, carpeta: F.carpeta, arranque: h?.id || null, ganchos: g.ganchos.map(x => ({ id: x.id, titulo: x.titulo, porque: x.porque, dur: x.dur })), elegido: g.elegido || null, tramos };
  },
  /** la deja en Beagu Studio. Si allí hay otra, no la toca salvo que se diga, y entonces antes la copia */
  async entrega(app, raiz, nombre, archivo, sustituye, copias, arranque) {
    const M = deBeagu(app), { G, B } = M, id = fichaDe(M, videoDe(M.C, raiz, nombre)), f = G.archivo(app, id), F = B.leer(app, id); if (M.V) await M.V.asegurar(app, F.clips.filter(c => c.transcrito).map(c => path.join(F.carpeta, c.nombre))); // para que allí también corte en los silencios
    const { propuesta } = JSON.parse(fs.readFileSync(archivo, 'utf8')), antes = B.leerJson(f);
    const r = G.resolver(app, id, propuesta); if (r.errores.length) return { errores: r.errores };
    const elige = () => { if (arranque) G.editar(app, id, { elegido: arranque }); return { errores: [] }; };
    const copia = () => { fs.mkdirSync(copias, { recursive: true }); fs.copyFileSync(f, path.join(copias, `${new Date().toISOString().replace(/[:.]/g, '-')} ${id}.json`)); }, sin = ({ creado: _, ...g }) => JSON.stringify(g);
    if (antes && mismo(antes, r.guion)) { const g = comoAlli(antes, r.guion); if (sin(g) !== sin(antes)) { copia(); B.escribir(f, g); } return elige(); } // ya estaba: se respeta lo que el usuario haya quitado allí
    if (antes && sustituye !== 'si') return { ya: antes.titulo };
    if (antes) copia();
    const g = G.guardar(app, id, propuesta); return g.errores.length ? { errores: g.errores } : elige();
  },
};

/* ---------- desde la pizarra ---------- */
/** -> lo que devuelve, o null si Beagu Studio falla o el disco no contesta */
const pide = (que, app, ...args) => new Promise(si => {
  const p = spawn(process.execPath, [YO, que, app, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let s = '', mal = '';
  const reloj = setTimeout(() => { p.kill(); si(null); }, Number(E.PIZARRA_BEAGU_TOPE || (que === 'mira' || que === 'fotos' ? 40000 : 240000))); // la primera vez que se escucha un vídeo tarda más
  p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { s += d; }); p.stderr.on('data', d => { mal = (mal + d).slice(-600); }); p.on('error', () => { clearTimeout(reloj); si(null); });
  p.on('close', c => { clearTimeout(reloj); if (c !== 0 && mal) console.error(new Date().toISOString(), 'Beagu Studio:', mal.trim()); try { si(c === 0 ? conAutor(JSON.parse(s)) : null); } catch { si(null); } });
});
const CADA = Number(E.PIZARRA_DISCO_CADA || 15000), PUERTO = Number(E.PIZARRA_BEAGU_PUERTO || 47615), ID = /^[a-z0-9-]{3,80}$/, FORMA = 4; // cambia cuando se saca algo más de lo grabado, para volver a leerlo
const huella = t => crypto.createHash('sha1').update(t).digest('hex'), lee = (f, si) => fsp.readFile(f, 'utf8').then(JSON.parse).catch(() => si);

/** dónde está Beagu Studio: lo que diga el canal, junto a la pizarra o donde se abrió la última vez */
export function dondeBeagu(canal) {
  if (canal?.beagu || E.PIZARRA_BEAGU) return path.resolve(canal?.beagu || E.PIZARRA_BEAGU);
  const casa = E.USERPROFILE || '', apuntado = (() => { try { return JSON.parse(fs.readFileSync(path.join(casa, '.vortex-factory.json'), 'utf8')).beagu; } catch { return null; } })(), sitios = [path.join(import.meta.dirname, '..', '..', 'beagu', 'app'), apuntado, path.join(casa, 'Documents', 'BeaguStudio', 'app')].filter(Boolean);
  return path.resolve(sitios.find(d => fs.existsSync(path.join(d, 'servidor', 'brutos.cjs'))) || sitios[0]);
}
/** los ajustes de Beagu Studio (servidor/ajustes.cjs): la música, los efectos y la marca. Con uno que no los tenga, sus carpetas de siempre */
export function ajustesDe(app) {
  const f = path.join(app, 'servidor', 'ajustes.cjs'); if (fs.existsSync(f)) return createRequire(f)('./ajustes.cjs');
  return { leer: () => ({}), sonidos: () => ({ musica: path.join(app, 'musica'), efectos: path.join(app, 'musica', 'efectos'), juntos: false }), paraLaPagina: () => '', guardar() { throw new Error('Este Beagu Studio no tiene ajustes.'); } };
}

export class Beagu {
  constructor({ datos, avisa }) { Object.assign(this, { datos, avisa }); E.PIZARRA_VOZ ||= path.join(datos, 'voz'); this.canales = new Map(); this.turno = Promise.resolve(); }
  app(canal) { return dondeBeagu(canal); }
  esta(canal) { return fs.existsSync(path.join(this.app(canal), 'servidor', 'brutos.cjs')); }
  dir(canal) { return path.join(this.datos, canal.id, 'beagu'); }

  /** lo último que se leyó: { videos, grabado: Map(vídeo -> lo grabado) } */
  async guardado(canal) {
    let c = this.canales.get(canal.id); if (c) return c.lista ? c : c.carga;
    c = { videos: [], grabado: new Map(), ilegibles: new Set(), cuando: 0, lista: false }; this.canales.set(canal.id, c);
    c.carga = (async () => { c.videos = await lee(path.join(this.dir(canal), 'videos.json'), []); for (const v of c.videos) if (v.ficha) { const g = await lee(path.join(this.dir(canal), `${v.ficha}.json`), null); if (g) c.grabado.set(v.nombre, g); } c.lista = true; return c; })();
    return c.carga;
  }
  /** Mira si ha cambiado algo en Beagu Studio y lee solo lo nuevo. Uno cada vez. */
  async alDia(canal, yaMismo = false) {
    if (!this.esta(canal)) return; const c = await this.guardado(canal);
    if (c.busca) { if (!yaMismo) return c.busca; await c.busca; } else if (!yaMismo && Date.now() - c.cuando < CADA) return;
    c.busca = this.actualiza(canal, c).finally(() => { c.busca = null; c.cuando = Date.now(); }); return c.busca;
  }
  async actualiza(canal, c) {
    const app = this.app(canal), r = await pide('mira', app, canal.videos), antes = JSON.stringify([c.videos, c.fallo]); c.fallo = !r;
    if (r?.listo) { // sin el disco de los vídeos vale lo último que se vio
      c.videos = r.videos; await fsp.mkdir(this.dir(canal), { recursive: true }); await escribir(path.join(this.dir(canal), 'videos.json'), JSON.stringify(c.videos));
    }
    if (JSON.stringify([c.videos, c.fallo]) !== antes) this.avisa('lista', { canal: canal.id });
    if (!r?.listo) return;
    for (const v of c.videos) {
      const ya = c.grabado.get(v.nombre); if (!v.ficha || (ya?.sello === v.sello && ya.forma === FORMA)) continue;
      const g = await pide('lee', app, canal.videos, v.nombre); if (!g) { if (!c.ilegibles.has(v.nombre)) { c.ilegibles.add(v.nombre); this.avisa('lista', { canal: canal.id }); } continue; }
      c.ilegibles.delete(v.nombre);
      const nuevo = { sello: v.sello, forma: FORMA, huella: huella(g.texto), ...g }, viejo = c.grabado.get(v.nombre); c.grabado.set(v.nombre, nuevo);
      await escribir(path.join(this.dir(canal), `${v.ficha}.json`), JSON.stringify(nuevo));
      if (viejo?.huella !== nuevo.huella || viejo.resumen !== nuevo.resumen || JSON.stringify(viejo.minis) !== JSON.stringify(nuevo.minis)) { this.avisa('notas', { canal: canal.id }); this.avisa('lista', { canal: canal.id }); }
    }
  }

  /** lo grabado de cada vídeo, con la misma forma que una nota de Obsidian */
  async notas(canal) {
    if (!this.esta(canal)) return []; const c = await this.guardado(canal);
    return c.videos.filter(v => v.ficha && c.grabado.has(v.nombre)).map(v => { const g = c.grabado.get(v.nombre); return { ruta: rutaGrabado(v.nombre), titulo: v.nombre, tipo: 'grabado', fecha: g.fecha, resumen: g.resumen, huella: g.huella, minis: g.minis.map(m => this.foto(canal, m)), hayVoz: g.hayVoz, ...(g.corto ? { corto: true } : {}) }; }).reverse();
  }
  /** las notas de Obsidian y lo grabado, todo junto */
  async todas(canal) { const [n, g] = await Promise.all([listar(canal.notas), this.notas(canal)]); return [...n, ...g]; }
  foto(canal, m) { return `${this.base || ''}/api/beagu/${canal.id}/foto?f=${encodeURIComponent(m)}`; }
  async grabado(canal, nota) {
    const g = esGrabado(nota) && this.esta(canal) && (await this.guardado(canal)).grabado.get(videoGrabado(nota)); if (!g) throw new Fallo(404, 'No encuentro lo grabado de ese vídeo en Brutos.'); return g;
  }
  /** para la ventana: los brutos con sus planos y sus fotogramas */
  async abierto(canal, nota) { const { brutos, tipos, resumen, voces } = await this.grabado(canal, nota); return { resumen, tipos, ...(voces ? { voces } : {}), brutos: brutos.map(b => ({ ...b, planos: b.planos.map(p => ({ ...p, mini: this.foto(canal, p.mini) })) })) }; }
  /** por dónde va cada vídeo, para la lista de pizarras. No espera a nada: avisa cuando sepa algo más. */
  async estados(canal) {
    if (!this.esta(canal)) return new Map(); const c = await this.guardado(canal); this.alDia(canal).catch(e => console.error('Beagu Studio:', e));
    return new Map(c.videos.map(v => { const g = c.grabado.get(v.nombre), { sello: _, ...resto } = v; return [v.nombre.toLowerCase(), { ...resto, nota: rutaGrabado(v.nombre), leido: !!g, ...(!g && c.ilegibles.has(v.nombre) ? { fallo: true } : {}), hayVoz: !!g?.hayVoz, sinEscuchar: g?.sinEscuchar || 0 }]; }).concat(c.fallo ? [['', { fallo: true }]] : []));
  }
  /** un fotograma de los que guarda Beagu Studio: solo de esas carpetas y solo para verlo */
  async imagen(canal, f) {
    const m = /^medios\/brutos\/([^/]+)\/min\/([\w.-]+)\/(\d{1,6})\.jpg$/.exec(f || ''); if (!m || !ID.test(m[1]) || /^\.+$/.test(m[2])) throw new Fallo(400, 'Esa imagen no es válida.');
    return fsp.readFile(path.join(this.app(canal), 'medios', 'brutos', m[1], 'min', m[2], `${m[3]}.jpg`)).catch(() => { throw new Fallo(404, 'No encuentro esa imagen.'); });
  }

  /* ---------- guion de montaje ---------- */
  archivo(canal, id) { if (!/^[\w-]{1,60}$/.test(id || '')) throw new Fallo(400, 'Ese guion de montaje no es válido.'); return path.join(this.datos, canal.id, 'montajes', `${id}.json`); }
  /** comprueba con Beagu Studio que cada frase y cada plano existen */
  async prueba(canal, f, video, propuesta, que = 'prueba', mas = {}) {
    await fsp.mkdir(path.dirname(f), { recursive: true }); await escribir(f, JSON.stringify({ video, propuesta, ...mas }));
    const r = await pide(que, this.app(canal), canal.videos, video, f); if (!r) throw new Fallo(502, 'No he podido comprobarlo con Beagu Studio. Mira si está conectado el disco de los vídeos y prueba otra vez.'); return r;
  }
  /** el arranque elegido en Beagu Studio, por su nombre, y desde cuándo */
  async elegido(canal, video) { const x = this.esta(canal) && (await this.guardado(canal)).videos.find(v => v.nombre === video)?.montaje; return x?.elegido ? { titulo: x.elegido, cuando: x.cuando || 0 } : null; }
  /** el guion de montaje de un resultado, listo para montar, con sus arranques */
  async largo(canal, f, arranque) {
    const p = await lee(f, null); if (!p) throw new Fallo(404, 'No encuentro ese guion de montaje. Pídelo otra vez.');
    const r = await pide('largo', this.app(canal), canal.videos, p.video, f, arranque || ''); if (!r) throw new Fallo(502, 'No he podido leer el guion de montaje. Mira si está conectado el disco de los vídeos.');
    if (r.errores.length) throw new Fallo(409, 'Los brutos han cambiado y hay trozos que ya no se encuentran. Rehaz el guion de montaje.'); return { ...r, video: p.video };
  }
  /** la ruta del reloj de un vídeo: { texto, sabeDonde } o null */
  async ruta(canal, video) { return (await pide('ruta', this.app(canal), canal.videos, video))?.ruta || null; }
  fotos(canal, video, brutos) { return pide('fotos', this.app(canal), canal.videos, video, JSON.stringify(brutos)); }
  /** lo deja en Beagu Studio, para elegir allí el gancho */
  entrega(canal, f, sustituye, arranque = '') {
    const r = this.turno.then(async () => {
      const p = await lee(f, null); if (!p) throw new Fallo(404, 'No encuentro ese guion de montaje. Pídelo otra vez.');
      const x = await pide('entrega', this.app(canal), canal.videos, p.video, f, sustituye ? 'si' : 'no', path.join(this.datos, canal.id, 'copias', 'beagu'), arranque);
      if (!x) throw new Fallo(502, 'No he podido pasarlo a Beagu Studio. Mira si está conectado el disco de los vídeos y prueba otra vez.');
      if (x.ya) return x; if (x.errores.length) throw new Fallo(409, 'Los brutos han cambiado y hay trozos que ya no se encuentran. Rehaz el guion de montaje.');
      this.alDia(canal, true).catch(e => console.error('Beagu Studio:', e)); return { hecho: true };
    });
    this.turno = r.catch(() => {}); return r;
  }

  /* ---------- abrirlo ---------- */
  /** Lo abre en la pestaña Brutos o en la de proyectos (motion). Si no está en marcha, lo arranca como su icono. */
  async abre(canal, ventana, donde = 'brutos') {
    if (!this.esta(canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador.');
    const vivo = () => fetch(`http://127.0.0.1:${PUERTO}/api/estado`, { signal: AbortSignal.timeout(1500) }).then(r => r.json()).then(r => !!r.servidor).catch(() => false);
    if (!(await vivo())) {
      const cmd = path.join(this.app(canal), 'iniciar.cmd'); if (!fs.existsSync(cmd)) throw new Fallo(404, 'No encuentro cómo abrir Beagu Studio. Ábrelo desde su icono.');
      spawn(`start "Beagu Studio - no cierres esta ventana mientras lo uses" /min "${cmd}"`, { shell: true, cwd: this.app(canal), env: { ...E, BEAGU_SIN_NAVEGADOR: '1' }, detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
      let ya = false; for (let i = 0; i < 40 && !ya; i++) { await new Promise(r => setTimeout(r, 400)); ya = await vivo(); }
      if (!ya) throw new Fallo(504, 'Beagu Studio no ha contestado. Ábrelo desde su icono.');
    }
    ventana(`http://localhost:${PUERTO}/#${donde}`); return { ok: true };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === YO) {
  try { process.stdout.write(JSON.stringify(await HACE[process.argv[2]](...process.argv.slice(3)))); } catch (e) { console.error(e?.stack || e); process.exitCode = 1; }
}
