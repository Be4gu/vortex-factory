// Aprender de vídeos de YouTube de otros: se bajan a baja calidad, se miden, Claude los mira y queda un informe (.scratch/estudios/spec.md).
// Cada vídeo se borra en cuanto Claude lo ha visto, y también si se para o si falla. Lo aprobado lo usan los guiones y los montajes.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Fallo, crear, escribir, leer, listar } from './notas.mjs';
import { mata } from './conector.mjs';
import { RECETAS } from '../comun/beagu.mjs';
import { APARTADOS, MAX_VIDEOS, apartado, enlaces, mios } from '../comun/estudio.mjs';

const AQUI = import.meta.dirname, hoy = () => new Date().toLocaleDateString('sv'), texto = description => ({ type: 'string', description });
const mmss = t => { const n = Math.max(0, Math.floor(t)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; }, s1 = t => String(Math.round(t * 10) / 10).replace('.', ',');
const plano = t => String(t).replace(/[[\]|<>]/g, ' ').replace(/\s+/g, ' ').trim(), en = (id, t) => `[${mmss(t)}](https://youtu.be/${id}?t=${Math.floor(t)})`;
const FICHA = { type: 'object', additionalProperties: false, required: ['ficha', 'trucos'], properties: {
  ficha: texto('Cómo está hecho este vídeo, en Markdown, sin título y con apartados «####»: el arranque, cómo avanza, el ritmo, los planos, los rótulos, el sonido hasta donde se sabe, lo que más repite la gente y el final. 350 palabras como mucho.'),
  trucos: { type: 'array', minItems: 1, maxItems: 10, description: 'Lo que se puede copiar, de más a menos útil.', items: { type: 'object', additionalProperties: false, required: ['truco', 'segundo', 'porque'], properties: { truco: texto('Qué hace, en una frase concreta.'), segundo: { type: 'number', description: 'En qué segundo del vídeo se ve.' }, porque: texto('Qué consigue, en una frase. Si es una suposición tuya, dilo.') } } } } };
const reglas = d => ({ type: 'array', maxItems: 8, description: d, items: texto('Una regla que se pueda cumplir y comprobar, con una cifra si la hay, y entre paréntesis de qué vídeo y minuto sale.') });
const JUNTO = { type: 'object', additionalProperties: false, required: ['titulo', 'resumen', 'largos', 'shorts', 'grabar', 'no', 'mensaje'], properties: {
  titulo: texto('Nombre corto de la nota, como «Cómo edita Outdoor Boys». Menos de 60 letras, sin fecha.'), resumen: texto('Qué tienen en común y qué es lo que más les funciona, en cuatro frases como mucho.'),
  largos: reglas('Reglas para montar los vídeos largos de {{autor}}.'), shorts: reglas('Reglas para montar sus shorts. Vacío si de estos vídeos no se saca nada para shorts.'), grabar: reglas('Qué tiene que grabar o decir {{autor}} para poder montar así.'),
  no: { type: 'array', maxItems: 5, items: texto('Algo que hacen y que a {{autor}} no le conviene, y por qué.') }, mensaje: texto('Una o dos frases para el chat: lo que más cambiaría en sus vídeos.') } };

const caso = d => ({ type: 'array', maxItems: 14, description: d, items: texto('«Cuando pasa esto, esto otro», con cuántas veces lo ha hecho y en qué minutos. Una sola cosa por regla.') });
const MIO = { type: 'object', additionalProperties: false, required: ['resumen', 'largos', 'shorts', 'grabar', 'no', 'mensaje'], properties: {
  resumen: texto('Cómo edita {{autor}}, en cuatro frases como mucho.'), largos: caso('Primero, cuándo pone cada transición (una regla por cada tipo que use y su caso) y cuándo acerca la imagen y cuánto. Después, los recursos encima, los rótulos, los efectos de sonido y con qué van, el ritmo y cuándo corta en seco. Siempre cuándo sí: que un vídeo no lleve algo no es una regla.'), shorts: caso('Lo mismo para sus shorts. Vacío si estos vídeos no son shorts y no se deduce nada.'), grabar: { ...caso('Lo que graba pensando en editar así. Vacío si no se ve.'), maxItems: 4 },
  no: { type: 'array', maxItems: 5, items: texto('Algo que repite y que quizá convendría cambiar, y por qué.') }, mensaje: texto('Una o dos frases para el chat: lo más suyo de su manera de editar y qué revisaría.') } };
/** lo que la pizarra sabe hacer al montar: las reglas tienen que poder cumplirse con esto */
const sabe = (paleta, propio) => `Al montar, la pizarra puede poner: transiciones «fundido», «negro», «destello», «zoom», «latigazo», «empuje», «barrido» y «circulo», con su duración; acercamiento «golpe» en un corte, con cuánto zoom, y «acercar» o «alejar» despacio; rótulos${propio ? ' con su marca (portada, lugar, datos, título de arriba y partes)' : ''}, y planos encima mientras se le oye${paleta.length ? `. Efectos de sonido: ${paleta.map(s => `«${s.nombre}»`).join(', ')}, al entrar un trozo o un plano de encima${paleta.some(s => s.nombre === 'pitido') ? ', y «pitido» encima de una palabra' : ''}` : ''}. En los vídeos largos pone también música de sus canciones, que baja sola cuando habla: di cuándo la pone, cuándo cambia y cuándo la quita. En los shorts no pone música${paleta.length ? '' : ', y en ninguno pone efectos de sonido'}.`;

const FALLOS = [[/SIN_PROYECTO/, 'no encuentro ese proyecto en DaVinci'], [/SIN_FINAL/, 'no encuentro el vídeo terminado'], [/SIN_YTDLP/, 'Me falta el programa que baja los vídeos (yt-dlp).', true], [/MUY_LARGO/, 'dura más de 100 minutos'], [/EN_DIRECTO/, 'es un directo sin terminar'], [/confirm your age|age.restricted/i, 'pide confirmar la edad'],
  [/not a bot|HTTP Error 429|Too Many Requests/i, 'YouTube no me deja bajarlo ahora mismo; prueba dentro de un rato'], [/private video|video unavailable|has been removed|not available|no longer available|members-only|SIN_DURACION/i, 'no está disponible para todo el mundo'], [/getaddrinfo|resolve host|timed out|urlopen error|connection/i, 'no he podido conectar con YouTube'], [/No space left|ENOSPC/i, 'no hay sitio en el disco']];
const porque = e => FALLOS.find(([re]) => re.test(e))?.[1] || 'no he podido bajarlo; si pasa con todos, hay que poner al día el programa que los baja (yt-dlp)';

export class Estudios {
  constructor({ datos, beagu, charlas, pizarras }) { Object.assign(this, { datos, beagu, charlas, pizarras }); charlas.estudios = this; }
  dir(canal, ...x) { return path.join(this.datos, canal.id, 'estudios', ...x); }
  /** si la pizarra se cerró de golpe a medias, no se queda ningún vídeo */
  async limpia(canal) { await fsp.rm(this.dir(canal), { recursive: true, force: true, maxRetries: 3 }); }

  /** los vídeos terminados del usuario que tienen su proyecto de DaVinci en este ordenador */
  async mios(canal) { if (!this.beagu.esta(canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador, y de él uso el programa que mira los vídeos.'); return this.lanza(canal, ['davinci.mjs', 'lista', this.beagu.app(canal), canal.videos]).fin; }
  /** mide un vídeo, de YouTube o del usuario -> { ficha, texto, hojas } */
  /** los efectos de sonido que usa el usuario y están en este ordenador. Si no se pueden leer, se monta sin ellos */
  async sonidos(canal) { return this.beagu.esta(canal) ? this.lanza(canal, ['davinci.mjs', 'sonidos', this.beagu.app(canal)]).fin.catch(() => []) : []; }
  /** Todo lo que hay para montar un vídeo largo: { paleta, canciones, niveles, ruta, rotulos }. Lo que falte, simplemente no se usa. `otros`: qué canciones llevan los otros vídeos, [{ cuando, canciones }] */
  async recursos(canal, video, otros = []) {
    if (!this.beagu.esta(canal)) return { paleta: [], canciones: [], ruta: null, rotulos: false }; const app = this.beagu.app(canal), [paleta, m, ruta] = await Promise.all([this.sonidos(canal), this.lanza(canal, ['musica.mjs', 'canciones', app, path.join(this.datos, 'canciones.json')]).fin.catch(() => ({ canciones: [] })), this.beagu.ruta(canal, video).catch(() => null)]);
    // las del vídeo anterior no se repiten, si quedan bastantes para elegir
    const davinci = new Map(); for (const c of m.canciones) for (const u of c.usos) davinci.set(u.cuando, [...(davinci.get(u.cuando) || []), c.nombre]); const [antes] = [...[...davinci].map(([cuando, canciones]) => ({ cuando, canciones })), ...otros].sort((a, b) => b.cuando - a.cuando), quedan = m.canciones.filter(c => !antes?.canciones.includes(c.nombre));
    return { paleta, canciones: quedan.length >= 6 ? quedan : m.canciones, todas: m.canciones, niveles: m.niveles, ruta, rotulos: ['src/model/marca-piezas.js', 'servidor/html/captura.cjs'].every(f => fs.existsSync(path.join(app, f))) };
  }
  mide(canal, x, dir, alPaso) { const plan = path.join(dir, 'plan.json'); fs.writeFileSync(plan, JSON.stringify({ ...x, dir })); return this.lanza(canal, x.id ? ['estudia.mjs', this.beagu.app(canal), plan] : ['davinci.mjs', 'mide', this.beagu.app(canal), canal.videos, plan], alPaso, x.id || x.video); }
  lanza(canal, [programa, ...args], alPaso = () => {}, que = '') {
    const p = spawn(process.execPath, ['--no-warnings', path.join(AQUI, programa), ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), alSalir = () => mata(p); process.once('exit', alSalir); let corte = null, mal = '', resto = '', r = null;
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { resto += d; const l = resto.split('\n'); resto = l.pop(); for (const x of l) try { const m = JSON.parse(x); if (m.fin) r = m.fin; else alPaso(m.t); } catch { /* a medias */ } }); p.stderr.on('data', d => { mal = (mal + d).slice(-3000); });
    const fin = new Promise((si, no) => { p.on('error', e => { mal += e.message; }); p.on('close', () => { process.off('exit', alSalir); if (corte) return no(corte); if (r) return si(r); console.error(new Date().toISOString(), 'Al estudiar', que, mal.trim().slice(-600)); no(Object.assign(new Fallo(502, porque(mal)), { nada: /SIN_YTDLP/.test(mal) })); }); });
    return { fin, para: () => { corte = new Fallo(499, 'Parado'); mata(p); } };
  }

  /** el encargo entero: vídeo a vídeo y, al final, lo que se saca de todos */
  estudia(ch, e, r) {
    const canal = ch.canal, propio = r.mio, ids = propio ? mios(e.texto) : enlaces(`${e.titulo}\n${e.texto}`).map(id => ({ id })); if (!ids.length) throw new Fallo(409, propio ? 'Elige qué vídeos tuyos quieres que mire: pulsa «Aprender de vídeos».' : 'Pega en el encargo el enlace de uno o varios vídeos de YouTube.');
    if (ids.length > MAX_VIDEOS) throw new Fallo(409, `Como mucho ${MAX_VIDEOS} vídeos en cada estudio. Reparte los demás en otro encargo.`); if (!this.beagu.esta(canal)) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador, y de él uso el programa que mira los vídeos.');
    this.charlas.empieza(ch, 'estudiar', e.id, async (llama, t, paso) => {
      const receta = r.usa.filter(u => u.clase === 'receta').map(u => u.texto).join('\n\n'), pide = e.texto.replace(/https?:\/\/\S+/g, '').replace(/^- .+ \(proyecto «.*$/gm, '').trim(), hechos = [], avisos = [], base = this.dir(canal);
      if (propio) { paso('Buscando tus proyectos de DaVinci'); const hay = await this.mios(canal); for (const x of ids) Object.assign(x, hay.find(h => h.proyecto === x.proyecto && h.linea === x.linea)); const sin = ids.filter(x => !x.archivo); if (sin.length) throw new Fallo(404, `No encuentro en DaVinci el proyecto de «${sin[0].video}», o su vídeo terminado. Vuelve a elegirlos en «Aprender de vídeos».`); }
      const SABE = sabe(propio ? await this.sonidos(canal) : [], propio);
      for (const [i, id] of ids.entries()) {
        const n = ids.length > 1 ? `Vídeo ${i + 1} de ${ids.length}. ` : '', dir = path.join(base, `${Date.now().toString(36)}-${i}`); await fsp.mkdir(dir, { recursive: true });
        try {
          const x = id, v = await paso(`${n}Empezando`, () => this.mide(canal, x, dir, y => paso(n + y))), imagenes = v.hojas.map(h => ({ tipo: 'image/jpeg', datos: fs.readFileSync(h.f).toString('base64') }));
          await fsp.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // ya está medido y en imágenes: el vídeo no hace falta
          paso(`${n}Mirando «${v.ficha.titulo.slice(0, 60)}»`);
          const s = await llama({ esquema: FICHA, conHerramientas: false, imagenes, texto: `<receta>\n${receta}\n</receta>\n\n<video>\n${v.texto}\n</video>\n\nLas imágenes son fotogramas con su minuto, en este orden: ${v.hojas.map((h, k) => `${k + 1}. ${h.titulo}`).join('; ')}.${pide ? `\n\n{{autor}} quiere que te fijes en: ${pide}` : ''}\n\n${propio ? `${x.deBeagu ? 'Este vídeo lo montó primero Beagu Studio y {{autor}} lo retocó a mano.\n' : ''}${SABE}\n\nCuenta cómo edita {{autor}} este vídeo, siguiendo la receta: en la ficha, con apartados «####» para el ritmo, las transiciones, los acercamientos, los recursos encima y el sonido; en los trucos, sus costumbres, de más a menos repetida. Las transiciones, los zooms y los sonidos de la lista son exactos. No puedes oírlo.` : 'Cuenta cómo está hecho este vídeo, siguiendo la receta. Solo lo que se ve en las imágenes, lo medido y lo que se dice. No puedes oírlo: del sonido, di solo lo que se deduce.'}` });
          hechos.push({ ...v.ficha, ...s.datos, ...(propio ? { deBeagu: x.deBeagu, archivo: x.archivo } : {}) });
        } catch (x) { if (x.codigo === 499 || x.nada || !(x instanceof Fallo) || !/^(https|YouTube|no |dura|es |pide)/.test(x.message)) throw x; avisos.push(`No he podido estudiar ${id.id ? `https://youtu.be/${id.id}` : `«${id.video}»`}: ${x.message}.`); }
        finally { await fsp.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(z => console.error('No se ha podido borrar', dir, z.message)); }
      }
      if (!hechos.length) throw new Fallo(502, avisos.join(' ')); paso('Sacando lo que te sirve'); if (propio) return this.juntaMios(ch, e, r, { llama, t, receta, pide, hechos, avisos, SABE });
      const mias = (await Promise.all((await listar(canal.notas)).filter(x => x.tipo === 'receta' && [RECETAS.montaje, RECETAS.corto].includes(x.titulo)).map(x => leer(canal.notas, x.ruta)))).map(x => `<receta_del_canal titulo=${JSON.stringify(x.titulo)}>\n${x.texto.slice(0, 12000)}\n</receta_del_canal>`), mat = r.usa.filter(u => u.clase !== 'receta').map(u => `<${u.clase} titulo=${JSON.stringify(u.titulo)}>\n${u.texto.slice(0, 20000)}\n</${u.clase}>`);
      const s = await llama({ esquema: JUNTO, conHerramientas: false, texto: `<receta>\n${receta}\n</receta>\n\n${[...mias, ...mat].join('\n\n')}\n\n${hechos.map(h => `<video titulo=${JSON.stringify(h.titulo)} canal=${JSON.stringify(h.canal)} dura="${mmss(h.dur)}" formato="${h.vertical ? 'vertical' : 'horizontal'}">\nPlano típico: ${s1(h.plano)} s. ${h.ficha}\n\nTrucos:\n${h.trucos.map(k => `- ${mmss(k.segundo)} ${k.truco} ${k.porque}`).join('\n')}\n</video>`).join('\n\n')}${pide ? `\n\n{{autor}} quiere que te fijes en: ${pide}` : ''}\n\nSaca lo que {{autor}} puede aplicar en su canal. Las reglas las leerá otro Claude cuando monte sus vídeos, así que tienen que entenderse solas. No repitas lo que ya dicen las recetas de {{autor}}; si algo las contradice, dilo en la regla.` });
      if (t.parado) throw new Fallo(499, 'Parado'); const d = s.datos, lista = l => l.map((x, i) => `${i + 1}. ${plano(x).replace(/^\d+[.)]\s*/, '')}`).join('\n'), rid = `rm${Date.now().toString(36)}${Math.random().toString(16).slice(2, 8)}`;
      const nota = [d.resumen, ...avisos.map(a => `> ⚠ ${a}`), ...Object.entries(APARTADOS).filter(([k]) => d[k].length).map(([k, x]) => `## ${x}\n${lista(d[k])}`), d.no.length ? `## Lo que no copiaría\n${lista(d.no)}` : '',
        `## Los vídeos, medidos\n| Vídeo | Dura | Plano típico | Cortes al empezar | Palabras por minuto | Lo que más se repite |\n| --- | --- | --- | --- | --- | --- |\n${hechos.map(h => `| ${plano(h.titulo)} (${plano(h.canal)}) | ${mmss(h.dur)} | ${s1(h.plano)} s | ${h.arranque.cortes} en ${Math.round(h.arranque.a)} s | ${h.palabras ?? 'no se sabe'} | ${h.picos.map(p => en(h.id, p.t)).join(', ') || 'YouTube no lo da'} |`).join('\n')}`,
        ...hechos.map(h => `## ${plano(h.titulo)}\n[Verlo en YouTube](https://youtu.be/${h.id}) · ${plano(h.canal)}\n\n${h.ficha.trim().replace(/^#{1,3}\s/gm, '#### ')}\n\n#### Trucos\n${h.trucos.map(k => `- ${en(h.id, Math.min(h.dur, Math.max(0, k.segundo)))} **${plano(k.truco)}** ${plano(k.porque)}`).join('\n')}`), 'Los vídeos se bajaron solo para mirarlos y ya están borrados. Los cortes los cuenta el ordenador; lo demás es lo que ve Claude en los fotogramas y en los subtítulos.'].filter(Boolean).join('\n\n');
      const recetas = r.usa.filter(u => u.clase === 'receta').map(u => `[[${u.titulo}]]`), cab = ['---', 'tipo: estudio', `canal: ${JSON.stringify(canal.nombre)}`, `recetas: ${JSON.stringify(recetas)}`, `videos: ${JSON.stringify(hechos.map(h => `https://youtu.be/${h.id}`))}`, `fecha: ${hoy()}`, 'hecho_con: Claude', '---', '', `# ${d.titulo}`, '', ''].join('\n');
      const ruta = await crear(canal.notas, 'Estudios', `${hoy()} ${d.titulo}`, cab + nota + '\n');
      this.charlas.di(ch, { de: 'claude', encargo: e.id, texto: `${d.mensaje}${avisos.length ? ` ${avisos.join(' ')}` : ''} Si lo apruebas, lo tendré en cuenta en tus guiones y montajes.`, resultado: { id: rid, tipo: 'estudio', hecho: Date.now(), nota: ruta, encargo: e.id, base: r.base, colocado: false } });
    });
  }

  /** lo del usuario: se junta con lo que ya se sabía de él y queda una sola nota al día */
  async juntaMios(ch, e, r, { llama, t, receta, pide, hechos, avisos, SABE }) {
    const canal = ch.canal, [antes] = (await this.aprobados(canal)).filter(x => x.propio), cambios = (await this.pedidos(canal)).slice(-60), s = await llama({ esquema: MIO, conHerramientas: false, texto: `<receta>\n${receta}\n</receta>\n\n${antes ? `<lo_que_ya_se_sabia_de_como_edita>\n${antes.texto.slice(0, 20000)}\n</lo_que_ya_se_sabia_de_como_edita>\n\n` : ''}${hechos.map(h => `<video titulo=${JSON.stringify(h.titulo)} dura="${mmss(h.dur)}"${h.deBeagu ? ' lo_monto_primero="Beagu Studio"' : ''}>\n${h.cortes} cortes, trozo típico de ${s1(h.plano)} s, ${h.transiciones.length} transiciones, ${h.golpes} acercamientos de golpe y ${h.lentos} zooms animados.\n${h.ficha}\n\nCostumbres:\n${h.trucos.map(k => `- ${mmss(k.segundo)} ${k.truco} ${k.porque}`).join('\n')}\n</video>`).join('\n\n')}${cambios.length ? `\n\n<lo_que_ha_pedido_cambiar_en_montajes_de_claude>\n${cambios.map(c => `- ${c.fecha}, ${c.tipo === 'corto' ? 'short' : 'vídeo largo'} «${c.titulo}»: ${c.pedido}`).join('\n')}\n</lo_que_ha_pedido_cambiar_en_montajes_de_claude>` : ''}${pide ? `\n\n{{autor}} quiere que te fijes en: ${pide}` : ''}\n\n${SABE}\n\nEscribe cómo edita {{autor}}, para que otro Claude monte sus vídeos como él y ponga las transiciones y los zooms donde los pondría él. Los vídeos van del más nuevo al más viejo. Cada regla, con su cuándo y con lo que la pizarra sabe poner. Las reglas las leerá otro Claude: no le expliques en cada una lo que la pizarra no sabe hacer; júntalo en una sola.${antes ? ' Pon al día lo que ya se sabía: conserva lo que siga valiendo, corrige lo que haya cambiado y suma las veces.' : ''}` });
    if (t.parado) throw new Fallo(499, 'Parado'); const d = s.datos, lista = l => l.map((x, i) => `${i + 1}. ${plano(x).replace(/^\d+[.)]\s*/, '')}`).join('\n'), rid = `rm${Date.now().toString(36)}${Math.random().toString(16).slice(2, 8)}`;
    const nota = [d.resumen, ...avisos.map(a => `> ⚠ ${a}`), ...Object.entries(APARTADOS).filter(([k]) => d[k].length).map(([k, x]) => `## ${x}\n${lista(d[k])}`), d.no.length ? `## Lo que yo revisaría\n${lista(d.no)}` : '',
      `## Los vídeos, medidos\n| Vídeo | Dura | Cortes | Trozo típico | Transiciones | Acercamientos | Encima |\n| --- | --- | --- | --- | --- | --- | --- |\n${hechos.map(h => `| ${plano(h.titulo)}${h.deBeagu ? ', con tus retoques' : ''} | ${mmss(h.dur)} | ${h.cortes} | ${s1(h.plano)} s | ${h.transiciones.length} | ${h.golpes + h.lentos} | ${h.encima} |`).join('\n')}`,
      ...hechos.map(h => `## ${plano(h.titulo)}\n${h.ficha.trim().replace(/^#{1,3}\s/gm, '#### ')}\n\n#### Costumbres\n${h.trucos.map(k => `- ${mmss(Math.min(h.dur, Math.max(0, k.segundo)))} **${plano(k.truco)}** ${plano(k.porque)}`).join('\n')}`), 'Los cortes, las transiciones, los zooms y los sonidos salen de tus proyectos de DaVinci, que solo se leen. El porqué es lo que deduce Claude.'].filter(Boolean).join('\n\n');
    const cab = ['---', 'tipo: estudio', 'de: mis vídeos', `canal: ${JSON.stringify(canal.nombre)}`, `recetas: ${JSON.stringify(r.usa.filter(u => u.clase === 'receta').map(u => `[[${u.titulo}]]`))}`, `videos: ${JSON.stringify(hechos.map(h => h.titulo))}`, `fecha: ${hoy()}`, 'hecho_con: Claude', '---', '', '# Cómo edito yo', '', ''].join('\n'), ruta = await crear(canal.notas, 'Estudios', `${hoy()} Cómo edito yo`, cab + nota + '\n');
    this.charlas.di(ch, { de: 'claude', encargo: e.id, texto: `${d.mensaje}${avisos.length ? ` ${avisos.join(' ')}` : ''} Si lo apruebas, montaré así tus vídeos.${antes ? ' Sustituye a lo que sabía de ti hasta ahora.' : ''}`, resultado: { id: rid, tipo: 'estudio', hecho: Date.now(), nota: ruta, encargo: e.id, base: r.base, colocado: false } });
  }

  /** lo que el usuario pide cambiar en los montajes: también es una manera de decir cómo edita */
  async pedidos(canal) { try { return JSON.parse(await fsp.readFile(path.join(this.datos, canal.id, 'pedidos.json'), 'utf8')); } catch { return []; } }
  async apunta(canal, { tipo, titulo }, pedido) { const l = [...await this.pedidos(canal), { fecha: hoy(), tipo, titulo, pedido: pedido.slice(0, 600) }].slice(-300); await escribir(path.join(this.datos, canal.id, 'pedidos.json'), JSON.stringify(l, null, 1)); }

  /** los estudios aprobados de todas las pizarras, lo más nuevo primero. De «cómo edito yo» solo vale el último, y va delante */
  async aprobados(canal) {
    const base = path.join(this.datos, canal.id), rutas = new Map();
    for (const n of await fsp.readdir(base).catch(() => [])) if (/^(ideas|shorts|v-[\w-]+)\.json$/.test(n)) try { for (const t of JSON.parse(await fsp.readFile(path.join(base, n), 'utf8')).tarjetas) if (t.clase === 'resultado' && t.tipo === 'estudio' && t.estado === 'ok') rutas.set(t.nota, Math.max(rutas.get(t.nota) || 0, t.hecho || 0)); } catch { /* esa pizarra no se puede leer ahora */ }
    const l = (await Promise.all([...rutas].sort((a, b) => b[1] - a[1]).map(([ruta]) => leer(canal.notas, ruta).catch(() => null)))).filter(Boolean).map(n => ({ ...n, propio: /^---[\s\S]*?\nde: mis vídeos\r?\n[\s\S]*?\n---/.test(n.texto) })); return [...l.filter(n => n.propio).slice(0, 1), ...l.filter(n => !n.propio).slice(0, 4)];
  }
  /** lo aprobado que sirve para `para` ('largos', 'shorts' o 'grabar'), de todas las pizarras del canal: [{ titulo, texto }], lo más nuevo primero */
  async aprendido(canal, ...para) {
    const out = []; for (const n of await this.aprobados(canal)) { const x = para.map(k => apartado(n.texto, APARTADOS[k])).filter(Boolean).join('\n'); if (x) out.push({ titulo: n.titulo.replace(/^\d{4}-\d\d-\d\d /, ''), ruta: n.ruta, propio: n.propio, texto: x.slice(0, n.propio ? 9000 : 6000) }); } return out;
  }
}
/** qué es cada cosa aprendida y quién manda si chocan */
export const quePinta = x => (x.propio ? 'Así edita {{autor}}, sacado de sus propios proyectos. Monta como él: esto manda sobre lo aprendido de otros canales. Si choca con una receta suya, manda la receta.' : 'Reglas que {{autor}} ha aprobado después de estudiar a otros canales. Aplícalas con lo que haya grabado. Si chocan con una receta suya o con cómo edita él, mandan esas.');
/** para meterlo en lo que se le pide a Claude */
export const enPedido = l => l.map(x => `\n\n<aprendido titulo=${JSON.stringify(x.titulo)}>\n${quePinta(x)}\n${x.texto}\n</aprendido>`).join('');
