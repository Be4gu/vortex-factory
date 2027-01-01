'use strict';
/* Avisos de privacidad en las transcripciones (Fase P.9).
   El usuario graba hablando solo y a veces se cuela una conversación con alguien de fuera de cámara, un mensaje de móvil, la salud de un familiar o de una mascota,
   un teléfono... Antes de publicar conviene saberlo. Es un detector por palabras (listas en español): no oye el audio ni entiende la frase, avisa de dónde mirar.
   avisosPrivacidad(frases) -> [{ desde, hasta, motivos: [...], extracto }]  (frases: [{ desde, hasta, texto, dudoso? }], segundos del archivo)
   Sin dependencias; lo usan el conector (transcribir_medio, analizar_video, transcribir_carpeta) y el guion del día. */

const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const PARIENTES = 'padre|madre|papa|mama|abuel[oa]|herman[oa]|hij[oa]|tio|tia|prim[oa]|novi[oa]|pareja|espos[oa]|marido|mujer|suegr[oa]|cunad[oa]|sobrin[oa]|amig[oa]|compan[eo]ro|compa|jefe|jefa|vecin[oa]|perro|perra|gato|gata|mascota|cachorro';
const SALUD = 'malo|mala|malos|enferm[oa]s?|hospital|ingresad[oa]|urgencias|veterinari[oa]|medic[oa]|doctor[a]?|fiebre|vomit\\w*|decaid[oa]|tripa|cancer|tumor|operad[oa]|operacion|medicacion|medicinas?|analitica|diagnostico|covid|infeccion|dolor|lesion|no (?:ha )?(?:querido|quiere) comer|no come|se encuentra mal|esta muy mal|ha empeorado';
const MENSAJERIA = '(?:whats?\\s?app|wasap|guasap|whatsap|telegram|messenger)|mensajes? (?:de|a|para|del)|(?:me|te|le) (?:ha |han )?(?:escrito|mandado un|enviado un|llamado|llama|escribe|manda un)|llamada|llamar(?:le|la|lo|me)? (?:a|por|al)|llamame|audios? de|nota de voz|numero de telefono|telefono de|movil de|contestar al|contestarle';
const NOMBRES = ['Alberto', 'Alejandro', 'Alicia', 'Álvaro', 'Ana', 'Andrea', 'Andrés', 'Ángel', 'Antonio', 'Beatriz', 'Carlos', 'Carmen', 'Carolina', 'Claudia', 'Daniel', 'David', 'Diego', 'Elena', 'Eva', 'Fernando', 'Francisco', 'Gonzalo', 'Guillermo', 'Hugo', 'Irene', 'Isabel', 'Iván', 'Jaime', 'Javier', 'Jesús', 'Jorge', 'José', 'Juan', 'Julia', 'Laura', 'Lucía', 'Luis', 'Manuel', 'Marcos', 'María', 'Marta', 'Miguel', 'Mónica', 'Nuria', 'Óscar', 'Pablo', 'Patricia', 'Paula', 'Pedro', 'Pilar', 'Rafael', 'Raúl', 'Roberto', 'Rocío', 'Rubén', 'Sandra', 'Sara', 'Sergio', 'Silvia', 'Sofía', 'Teresa', 'Víctor', 'Yolanda'];
const NOMBRES_N = new Map(NOMBRES.map(n => [norm(n), n]));

const reParientes = new RegExp(`\\b(?:tu|mi|su|vuestro|nuestro|el|la|tus|mis)\\s+(?:${PARIENTES})\\b`);
const reSalud = new RegExp(`\\b(?:${SALUD})\\b`);
const reMensajeria = new RegExp(`\\b(?:${MENSAJERIA})\\b`);
// «me dice tu padre», «tu madre me ha dicho», «me escribe mi hermano»
const reConversacion = new RegExp(`\\bme (?:dice|ha dicho|dijo|pregunta|ha preguntado|pide|ha pedido|escribe|ha escrito|manda|ha mandado|llama|ha llamado)\\s+(?:tu|mi|su|el|la)?\\s*(?:${PARIENTES})\\b|\\b(?:tu|mi|su)\\s+(?:${PARIENTES})\\s+me\\s+(?:dice|ha dicho|dijo|pregunta|ha preguntado|pide|ha pedido|escribe|ha escrito|manda|ha mandado|llama|ha llamado)\\b|\\b(?:te quiero|te echo de menos|te mando un beso)\\b`);
const reDato = /\b(?:\d[\s.-]?){9,}\b|\barroba\b|\b[\w.+-]+@[\w-]+\.\w+\b|\bdni\b|\biban\b|\bcontrasena\b|\bmi direccion\b|\bvivo en la calle\b|\bnumero de (?:cuenta|tarjeta|telefono)\b/;

/** los motivos de UNA frase (sin contexto): { mensajeria, conversacion, dato, nombre, pariente, salud } */
function marcasDe(texto) {
  const n = norm(texto), nombre = [];
  // nombre de pila de otra persona: en la lista (con mayúscula en el texto original) o tras «mi/tu/su amigo|novia…»
  for (const m of String(texto).matchAll(/[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+/g)) { const k = NOMBRES_N.get(norm(m[0])); if (k && m.index > 0) nombre.push(k); }
  for (const m of String(texto).matchAll(new RegExp(`\\b(?:mi|tu|su)\\s+(?:${PARIENTES})\\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)`, 'gi'))) if (/^[A-ZÁÉÍÓÚÑ]/.test(m[1])) nombre.push(m[1]);
  return { mensajeria: reMensajeria.test(n), conversacion: reConversacion.test(n), dato: reDato.test(n), nombre: nombre.length > 0, pariente: reParientes.test(n), salud: reSalud.test(n) };
}

/** Avisos de privacidad de una lista de frases. Opciones: `contexto` (s en que una palabra de salud y un tercero se juntan, 12), `unir` (s para fundir avisos seguidos, 4). */
function avisosPrivacidad(frases, { contexto = 12, unir = 4, extracto = 70 } = {}) {
  const fr = (frases || []).filter(f => f && !f.dudoso && Number.isFinite(+f.desde) && Number.isFinite(+f.hasta) && f.texto).map(f => ({ ...f, desde: +f.desde, hasta: +f.hasta, m: marcasDe(f.texto) }));
  const hallazgos = [];
  fr.forEach((f, i) => {
    const motivos = [];
    if (f.m.conversacion) motivos.push('conversación privada');
    if (f.m.mensajeria) motivos.push('mensajería o teléfono');
    if (f.m.dato) motivos.push('dato personal (teléfono, correo, cuenta)');
    if (f.m.salud && (f.m.pariente || fr.some((g, j) => j !== i && g.m.pariente && Math.abs(g.desde - f.desde) <= contexto))) motivos.push('salud de un tercero o de una mascota');
    if (f.m.nombre) motivos.push('nombre de otra persona');
    if (motivos.length) hallazgos.push({ desde: f.desde, hasta: f.hasta, motivos, texto: f.texto });
  });
  // los hallazgos seguidos (a menos de `unir` s) se funden en un solo aviso
  const out = [];
  for (const h of hallazgos) {
    const u = out[out.length - 1];
    if (u && h.desde - u.hasta <= unir) { u.hasta = Math.max(u.hasta, h.hasta); for (const m of h.motivos) if (!u.motivos.includes(m)) u.motivos.push(m); }
    else out.push({ desde: h.desde, hasta: h.hasta, motivos: [...h.motivos], extracto: h.texto.length > extracto ? h.texto.slice(0, extracto - 1) + '…' : h.texto });
  }
  return out.map(a => ({ ...a, desde: Math.round(a.desde * 100) / 100, hasta: Math.round(a.hasta * 100) / 100 }));
}

const t1 = s => (Math.round(s * 10) / 10).toString().replace('.', ',');
/** el bloque de texto para los resultados del conector ('' si no hay nada) */
function textoAvisos(avisos) {
  if (!avisos || !avisos.length) return '';
  return `AVISOS DE PRIVACIDAD (avisos_privacidad: ${avisos.length}; detector por palabras, revisa el audio antes de publicar o corta esos tramos):\n`
    + avisos.slice(0, 20).map(a => `  [${t1(a.desde)}–${t1(a.hasta)} s] ${a.motivos.join(' + ')}: «${a.extracto}»`).join('\n') + (avisos.length > 20 ? `\n  … (${avisos.length - 20} más)` : '');
}

module.exports = { avisosPrivacidad, textoAvisos, marcasDe };
