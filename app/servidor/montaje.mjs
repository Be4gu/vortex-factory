// El guion de montaje: qué le pide la pizarra a Claude, cómo se lee en Obsidian y cómo se quita lo que no cuadra con lo grabado.
// La forma de los trozos es la de Beagu Studio (servidor/guion.cjs allí): él busca las frases y pone los segundos exactos.

import { diMusica } from './musica.mjs';

const texto = description => ({ type: 'string', description }), numero = description => ({ type: 'number', description });
const TROZO = { type: 'object', additionalProperties: false, properties: {
  clip: texto('El bruto, por su número: "172". Va con «frase», o con «de» y «a» si no se dice nada.'),
  frase: texto('Lo que dice {{autor}} en ese bruto, copiado tal cual de lo grabado. «…» en medio es todo lo que haya entre el principio y el final. Las tomas falsas y las pausas se quitan solas.'),
  plano: texto('En vez de clip y frase: un plano entero por su nombre, "173@180". Para lo que no lleva voz.'),
  seg: numero('Con «plano»: cuántos segundos usar, desde su mejor trozo.'), de: numero('Segundo del bruto en que empieza.'), a: numero('Segundo del bruto en que acaba.'),
  encima: { type: 'array', maxItems: 6, description: 'Planos sin voz que tapan la imagen mientras se le oye.', items: { type: 'object', additionalProperties: false, required: ['plano'], properties: { plano: texto('Nombre del plano: "177@0".'), seg: numero('Cuántos segundos.'), en: numero('En qué segundo de este trozo aparece.'), efecto: { type: 'string', enum: ['acercar', 'alejar'] } } } },
  rotulo: texto('Texto en pantalla, de menos de 60 letras. « · » separa dos líneas.'),
  efecto: { type: 'string', enum: ['acercar', 'alejar', 'golpe'], description: 'Zoom lento, o «golpe»: la imagen entra ya acercada, para tapar un corte o subrayar una frase.' },
  zoom: numero('Con «golpe»: cuánto se acerca, de 1,05 a 2. Si no se dice, 1,14.'),
  transicion: { type: 'string', enum: ['fundido', 'negro', 'destello', 'zoom', 'latigazo', 'empuje', 'barrido', 'circulo'], description: 'Cómo entra este trozo. Sin ella, corte seco, que es lo normal. Cuándo y cuál, según la receta y según cómo edita {{autor}}, si se sabe.' }, dura: numero('Con «transicion»: cuántos segundos dura, de 0,15 a 2.'),
  nota: texto('Algo que {{autor}} deba saber de este trozo.') } };
const TROZOS = { type: 'array', minItems: 1, maxItems: 60, items: TROZO };
export const MONTAR = { type: 'object', additionalProperties: false, required: ['titulo', 'ganchos', 'bloques', 'notas', 'mensaje'], properties: {
  titulo: texto('Título del vídeo.'),
  ganchos: { type: 'array', minItems: 3, maxItems: 3, description: 'Tres arranques distintos, para que {{autor}} elija uno. Cuando los nombres, usa su título, nunca un número ni una letra: es lo que se ve en Beagu Studio.', items: { type: 'object', additionalProperties: false, required: ['titulo', 'porque', 'tramos'], properties: { titulo: texto('Nombre corto.'), porque: texto('Por qué puede enganchar, en una frase.'), tramos: TROZOS } } },
  bloques: { type: 'array', minItems: 1, maxItems: 40, description: 'El resto del vídeo, en orden.', items: { type: 'object', additionalProperties: false, required: ['titulo', 'tramos'], properties: { titulo: texto('Nombre corto, sin número.'), nota: texto('Solo si hace falta explicar algo.'), tramos: TROZOS } } },
  notas: texto('Lo que {{autor}} debe saber antes de montarlo, en dos o tres frases.'),
  mensaje: texto('Una o dos frases para el chat: qué gancho elegirías y qué queda por mirar.') } };

const ROTULO = {
  rotulo: texto('Rótulo en pantalla, con la marca de {{autor}}. Corto: menos de 45 letras. Sus cifras, solo si las dice él o salen de su ruta.'),
  clase: { type: 'string', enum: ['titulo', 'lugar', 'datos', 'portada', 'partes'], description: 'Cómo es el rótulo. «titulo»: una frase arriba. «lugar»: el nombre del sitio, abajo. «datos»: una ficha con un dato grande y, si hace falta, una lista. «portada»: el título del vídeo, una vez, al empezar. «partes»: el nombre de una parte nueva.' },
  detalle: texto('La línea pequeña del rótulo. En «lugar», la zona («Sierra de Guadarrama»). En «datos», qué es ese dato. En «portada», una frase corta. En «partes», «Parte 2». En «titulo», nada.'),
  lista: { type: 'array', maxItems: 6, items: { type: 'string' }, description: 'Solo en «datos»: lo que va enumerando, una cosa corta por línea.' },
  resalta: texto('La palabra del rótulo que va en color, copiada tal cual. No en «lugar».') };
const SENAL = texto('Solo si en ese plano sale algo que cuesta ver (un animal, una cumbre, un refugio) y {{autor}} lo señala con lo que dice: qué es, en dos o tres palabras. La pizarra lo busca y lo rodea con un círculo; si no lo ve claro, no lo pone.');
/** El guion de montaje con lo que hay en este ordenador. Sin nada, el de siempre. `paleta`: sus sonidos (davinci.mjs); `canciones`: las suyas (musica.mjs); `ruta`: la del reloj; `rotulos`: si se pueden pintar los de su marca */
export function montarCon({ paleta = [], canciones = [], ruta = null, rotulos = false } = {}) {
  const base = conSonidos(paleta); if (!canciones.length && !ruta && !rotulos) return base; const e = structuredClone(base), G = e.properties.ganchos.items.properties, B = e.properties.bloques.items.properties;
  if (canciones.length) G.musica = B.musica = { type: 'string', enum: [...canciones.map(c => c.nombre), 'ninguna'], description: 'La canción que empieza a sonar aquí. Sin ella, sigue la de antes. «ninguna» la para.' };
  for (const T of [G.tramos, B.tramos]) { const p = T.items.properties; if (rotulos) { Object.assign(p, ROTULO); p.senal = SENAL; p.encima.items.properties.senal = SENAL; } if (rotulos) p.mapa = { type: 'object', additionalProperties: false, required: ruta ? ['lugar'] : ['lugar', 'lat', 'lon'], description: 'Aquí sale el mapa «Dónde está» con ese sitio: tapa la imagen unos 4 segundos mientras se le sigue oyendo. Si el trozo lleva también un rótulo, sale justo después.', properties: { lugar: texto('El sitio, como lo llama la gente: "Llanes".'), zona: texto('La sierra, la comarca o la provincia, si se sabe.'), lat: numero(`Latitud del sitio, con tres decimales: 43.421.${ruta ? ' En el mapa de la ruta no se pone: sale del reloj.' : ''}`), lon: numero('Longitud, con tres decimales. Al oeste de Greenwich es negativa: -4.755.') } }; }
  return e;
}
/** cómo se usan los rótulos, el mapa y la señal, para decírselo a Claude */
export const diRotulos = ({ ruta, rotulos }) => (!rotulos ? '' : `\n\n<rotulos_del_canal>\nEn sus vídeos pone un rótulo cada 35 segundos, más o menos: no pases de ahí, y nunca dos seguidos en menos de 8 segundos. La portada, al acabar el gancho. «lugar», al llegar a un sitio con nombre; la zona, solo en el primero. «datos», cuando da cifras o enumera. «titulo», para una frase que resume o adelanta algo; no repitas lo que se está oyendo.\n${ruta ? `Hay ruta grabada con el reloj: ${ruta.texto}. Esas cifras son buenas. Si él dice otra, usa la de la ruta o no pongas ninguna. ${ruta.sabeDonde ? 'En los rótulos de «lugar», el kilómetro y la altitud los pone la pizarra: no los escribas.' : 'No se sabe en qué kilómetro está cada plano: no lo pongas.'} Pon el mapa de la ruta una vez, donde dice a dónde va, sin latitud ni longitud: el punto sale del reloj.` : 'No hay ruta grabada en la carpeta del vídeo, así que no hay kilómetros ni altitud, pero el mapa sí se puede poner. Si es un vídeo de una ruta, díselo en «mensaje»: si deja ahí el GPX del reloj, habrá las dos cosas.'}\nSi el vídeo va por varios sitios, un mapa al llegar a cada uno (pueblo, parque, lago…), y en ese mismo trozo su rótulo de «partes» o de «lugar». Cada mapa sale del sitio anterior y va hasta el nuevo. La latitud y la longitud de un sitio conocido las sabes: ponlas. Si no estás seguro de dónde está, no pongas ese mapa y dilo en «mensaje».\nNinguna cifra inventada, tampoco de altitud o de distancia, aunque la sepas.\n</rotulos_del_canal>`);
/** todo lo que se le cuenta a Claude de lo que hay para montar */
export const diTodo = x => diSonidos(x.paleta || []) + diRotulos(x) + diMusica(x.canciones);
/** MONTAR con los efectos de sonido que tiene el usuario; sin ellos, el de siempre */
function conSonidos(paleta) {
  if (!paleta.length) return MONTAR; const nombres = paleta.map(s => s.nombre), otros = nombres.filter(n => n !== 'pitido'), e = structuredClone(MONTAR), sonido = d => ({ type: 'string', enum: otros, description: d });
  const pon = T => { const p = T.items.properties; if (otros.length) { p.sonido = sonido('Efecto que suena al entrar este trozo, con su transición, su acercamiento o su rótulo. Solo como los usa {{autor}}; si no, nada.'); p.encima.items.properties.sonido = sonido('Efecto que suena al aparecer este plano o esta imagen.'); } if (nombres.includes('pitido')) p.pitidos = { type: 'array', maxItems: 8, items: { type: 'string' }, description: 'Palabras de este trozo que se tapan con un pitido, copiadas tal cual: solo los tacos fuertes, si {{autor}} lo hace así.' }; };
  pon(e.properties.ganchos.items.properties.tramos); pon(e.properties.bloques.items.properties.tramos); return e;
}
/** qué sonidos hay y cómo los usa él, para decírselo a Claude */
export const diSonidos = paleta => (paleta.length ? `\n\n<efectos_de_sonido_del_canal>\nSacado de sus proyectos: cada uno, cuántas veces lo ha usado y con qué.\n${paleta.map(s => `- ${s.nombre}: ${s.veces} veces${s.nombre === 'pitido' ? ', encima de los tacos' : s.con ? `, con ${s.con}` : ', suelto'}`).join('\n')}\nÚsalos en esos mismos casos y con mesura: un vídeo suyo de 12 minutos lleva entre 5 y 25. Nunca dos a la vez, y ninguno si no hay un motivo. El volumen y el momento exacto los pone la pizarra.\n</efectos_de_sonido_del_canal>` : '');

/** los números los pone Beagu Studio: «1. La duda» y «Gancho A: La duda» son «La duda» */
export const sinNumeros = p => ({ ...p, ...Object.fromEntries(['ganchos', 'bloques'].map(k => [k, (p[k] || []).map(x => ({ ...x, titulo: x.titulo.replace(/^\s*(?:(?:bloque|gancho)\s*[A-C\d]*\s*[.):·-]|\d+\s*[.):·-])\s*/i, '') || x.titulo }))])) });

/** Quita de la propuesta los trozos que Beagu Studio no encuentra («Gancho A, tramo 3: …», «Bloque 2, tramo 1, encima: …»). -> { propuesta, quitados } */
export function poda(propuesta, errores) {
  const p = structuredClone(propuesta), fuera = new Set(), sinEncima = new Set(); let quitados = 0;
  for (const e of errores) { const m = /^(?:Gancho ([ABC])|Bloque (\d+)), tramo (\d+)(, encima)?:/.exec(e); if (m) (m[4] ? sinEncima : fuera).add(`${m[1] ? 'g' + 'ABC'.indexOf(m[1]) : 'b' + (m[2] - 1)}.${m[3] - 1}`); }
  const limpia = (l, k) => l.map((x, i) => ({ ...x, tramos: x.tramos.filter((t, j) => {
    const c = `${k}${i}.${j}`; if (fuera.has(c)) { quitados++; return false; }
    if (sinEncima.has(c) && t.encima) { delete t.encima; quitados++; } return true;
  }) })).filter(x => x.tramos.length);
  p.ganchos = limpia(p.ganchos || [], 'g'); p.bloques = limpia(p.bloques || [], 'b'); return { propuesta: p, quitados };
}

/* ---------- los planos favoritos ---------- */
/** los favoritos de lo grabado: [{ corto, id, de, a, frases?, privado? }] */
export const favoritosDe = g => (g?.brutos || []).flatMap(b => b.planos.filter(p => p.fav).map(p => ({ ...p, corto: b.corto })));
/** los ratos de los brutos que salen en unos trozos ya cuadrados: [{ corto, de, a }] */
export const usado = tramos => tramos.filter(t => !t.fuera).flatMap(t => [...t.trozos.map(([de, a]) => ({ corto: t.corto, de, a })), ...(t.encima || []).map(e => ({ corto: e.corto, de: e.de, a: e.de + e.dur }))]).map(u => ({ corto: u.corto, de: Math.round(u.de * 100) / 100, a: Math.round(u.a * 100) / 100 }));
/** los favoritos que no salen: un trozo elegido, si no sale entero; de los demás, cuenta si se ven al menos dos segundos, o casi la mitad de los que son muy cortos */
export const sinUsar = (favoritos, usa) => favoritos.filter(p => usa.filter(u => u.corto === p.corto).reduce((s, u) => s + Math.max(0, Math.min(u.a, p.a) - Math.max(u.de, p.de)), 0) < (p.entero ? p.a - p.de - .35 : Math.min(2, .4 * (p.a - p.de))));
/** cómo se le dice a Claude cuáles son. Lo que puede ser privado va sin lo que se oye */
export const diFavoritos = l => l.map(p => `- ${p.id} (${mmss(p.de)}–${mmss(p.a)}, ${s1(p.a - p.de)} s${p.entero ? ', trozo elegido: tiene que salir entero, con «plano»' : ''}): ${p.privado ? 'puede nombrar a alguien, así que no te enseño lo que dice, pero {{autor}} lo ha elegido. Ponlo con «plano»' : (p.frases || []).filter(x => !x.falsa).map(x => x.t).join(' ') || 'sin voz'}`).join('\n');
/** lo que el usuario ha cambiado en la nota del guion, línea a línea: { quita, pon } */
export function cambiosDeNota(vieja, nueva) {
  const L = t => String(t).replace(/\r/g, '').split('\n').map(x => x.trim()).filter(x => x && !/^(# |> |Esta nota es para leerlo)/.test(x)), resta = (a, b) => { const m = new Map(); for (const x of b) m.set(x, (m.get(x) || 0) + 1); return a.filter(x => { const n = m.get(x) || 0; if (n) m.set(x, n - 1); return !n; }); };
  return { quita: resta(L(vieja), L(nueva)), pon: resta(L(nueva), L(vieja)) };
}

const mmss = t => { const n = Math.max(0, Math.round(t)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const s1 = t => String(Math.round(t * 10) / 10).replace('.', ','), s1x = v => String(Math.round(v * 100) / 100).replace('.', ',');
const CLASE = { lugar: 'lugar', datos: 'datos', portada: 'portada', partes: 'parte nueva' }, EFECTO = { acercar: 'acercándose despacio', alejar: 'alejándose despacio', golpe: 'acercamiento de golpe' }, TRANSICION = { fundido: 'fundido', negro: 'fundido a negro', destello: 'destello', zoom: 'zoom', latigazo: 'latigazo', empuje: 'empuje', barrido: 'barrido', circulo: 'círculo' };
const plano = t => String(t).replace(/\s+/g, ' ').replace(/[[\]|]/g, ' ').trim(); // que el texto no rompa la nota
const trozo = t => [`- **${t.corto}** ${mmss(t.de)}–${mmss(t.a)} (${s1(t.dur)} s): ${t.texto ? `«${plano(t.texto)}»` : 'sin voz'}`,
  ...[t.rotulo && `rótulo${CLASE[t.pide?.clase] ? ` de ${CLASE[t.pide.clase]}` : ''} «${plano(t.rotulo)}»${t.pide?.detalle ? ` (${plano(t.pide.detalle)})` : ''}${t.pide?.lista?.length ? `: ${t.pide.lista.map(plano).join(', ')}` : ''}`, t.pide?.mapa?.lugar && `mapa de dónde está «${plano(t.pide.mapa.lugar)}»`, t.pide?.senal && `señala «${plano(t.pide.senal)}»`, ...[].concat(t.pide?.encima || []).filter(e => e?.senal).map(e => `señala «${plano(e.senal)}» en ${plano(e.plano || e.clip)}`), t.encima && `encima, ${t.encima.map(e => `${e.corto} desde ${mmss(e.de)} (${s1(e.dur)} s)`).join(' y ')}`, t.efecto && EFECTO[t.efecto] + (t.efecto === 'golpe' && t.pide?.zoom ? ` (×${s1x(t.pide.zoom)})` : ''), t.transicion && `entra con ${TRANSICION[t.transicion]}${t.pide?.dura ? ` de ${s1(t.pide.dura)} s` : ''}`, t.pide?.sonido && `suena «${plano(t.pide.sonido)}»`, t.pide?.pitidos?.length && `pitido en ${t.pide.pitidos.map(x => `«${plano(x)}»`).join(' y ')}`, ...[].concat(t.pide?.encima || []).filter(e => e?.sonido).map(e => `suena «${plano(e.sonido)}» con ${plano(e.plano || e.clip)}`), t.nota && plano(t.nota)].filter(Boolean).map(x => `  - ${x}`),
  ...(t.elegido ? ['  - trozo elegido por ti'] : t.texto && t.pide && !t.pide.frase ? ['  - ⚠ aquí se te oye hablar'] : []), ...(t.avisos || []).filter(a => !/^sin silencio/.test(a)).map(a => `  - ⚠ ${plano(a)}`)].join('\n');

/** el guion ya cuadrado por Beagu Studio, para leerlo en Obsidian */
export function enNota(g, propuesta) {
  const n = g.bloques.length, suena = x => (x?.musica ? (x.musica === 'ninguna' ? 'Sin música.' : `Música: ${plano(x.musica)}.`) : '');
  return [`${g.ganchos.length} ganchos para elegir y ${n} ${n === 1 ? 'bloque' : 'bloques'}: unos ${mmss(g.dur)} en total.`, g.notas ? plano(g.notas) : '', 'Esta nota es para leerlo. El gancho se elige al montar el vídeo, y luego se puede cambiar en su tarjeta.',
    ...g.ganchos.flatMap((h, i) => [`## Gancho: ${plano(h.titulo)} (${Math.round(h.dur)} s)`, h.porque ? plano(h.porque) : '', suena(propuesta?.ganchos?.[i]), h.tramos.map(trozo).join('\n'), h.avisos.length ? h.avisos.map(a => `> ⚠ ${plano(a)}`).join('\n') : '']),
    ...g.bloques.flatMap((b, i) => [`## ${i + 1}. ${plano(b.titulo)} (${mmss(b.dur)})`, b.nota ? plano(b.nota) : '', suena(propuesta?.bloques?.[i]), b.tramos.map(trozo).join('\n')])].filter(Boolean).join('\n\n');
}
