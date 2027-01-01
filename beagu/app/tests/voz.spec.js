// @ts-check
// Los cortes, en los silencios (servidor/voz.cjs): las palabras mal colocadas por Whisper vuelven a su sitio y ninguna frase se corta a mitad de palabra
const { test, expect } = require('@playwright/test');
const VOZ = require('../servidor/voz.cjs'), G = require('../servidor/guion.cjs');

const w = (texto, desde, hasta) => ({ texto, desde, hasta });
// un caso que pasó: Whisper colgó «¿Nosotras» del final de «barbaridad», que se dice dos segundos antes
const W = [w('locura,', 129.17, 129.68), w('qué', 130.54, 130.77), w('barbaridad.', 130.77, 131.026), w('¿Nosotras', 131.026, 131.23), w('tenemos', 133.73, 134.16), w('una', 134.16, 134.46), w('foto?', 134.46, 134.54)];
const V = [[129.25, 129.7], [130.59, 131.33], [132.99, 133.09], [133.76, 134.62]];
const ficha = { clips: [{ corto: '991', nombre: '991.mp4', dur: 200 }], planos: [] }, tx = mas => () => ({ palabras: W, frases: [], tomas: [], privado: [], ...mas });

test('la palabra colgada del final de otra vuelve a su sitio', () => {
  const R = VOZ.repara(W, V); expect(R[2].hasta).toBe(131.33); expect(R[3].desde).toBe(132.99); expect(R[6].hasta).toBe(134.62);
  expect(W[2].hasta).toBe(131.026); expect(VOZ.repara(W, null)).toEqual(W); expect(VOZ.repara(R, V)).toEqual(R); // no toca las de entrada, y repetirlo no cambia nada
  const [f, g] = VOZ.reparaFrases([{ desde: 129.17, hasta: 131.03, texto: 'locura, qué barbaridad.', palabras: W.slice(0, 3) }, { desde: 131.026, hasta: 134.54, texto: '¿Nosotras tenemos una foto?', palabras: W.slice(3) }], V);
  expect([f.desde, f.hasta, g.desde, g.hasta]).toEqual([129.17, 131.33, 132.99, 134.62]);
});
test('una frase del guion de montaje acaba en el silencio; sin haber escuchado el vídeo, como siempre', () => {
  const pide = { clip: '991', frase: 'locura, qué barbaridad.' }, antes = G.resolverTramo(pide, ficha, tx()), ahora = G.resolverTramo(pide, ficha, tx({ palabras: VOZ.repara(W, V), oida: V }));
  expect(antes.tramo.a).toBe(131.03); expect(ahora.tramo.a).toBe(131.51); expect(ahora.tramo.de).toBe(129.05); expect(ahora.tramo.texto).toBe('locura, qué barbaridad.'); expect(ahora.avisos).toEqual([]);
});
test('donde se habla de seguido, avisa de qué viene pegado; y dos frases seguidas no repiten sonido', () => {
  const P = [w('por', 1, 1.2), w('el', 1.2, 1.3), w('tiempo,', 1.3, 1.8), w('aunque', 1.8, 2.1), w('estaba', 2.1, 2.6), w('lloviendo', 2.6, 3.2)], oida = [[1, 3.2]], de = () => ({ palabras: P, frases: [], tomas: [], privado: [], oida });
  const r = G.resolverTramo({ clip: '991', frase: 'por el tiempo,' }, ficha, de); expect(r.avisos).toEqual(['sin silencio al acabar: «…por el tiempo,» sigue con «aunque estaba lloviendo»']); expect(r.tramo.a).toBeLessThan(1.9);
  expect(VOZ.acaba(2.9, oida)).toEqual({ t: 3.38, limpio: true }); expect(VOZ.empieza(1.2, oida)).toEqual({ t: .92, limpio: true }); expect(VOZ.acaba(5, oida)).toEqual({ t: 5.18, limpio: true });
  const { trozos } = VOZ.afina([[.9, 1.8], [1.8, 3.3]], P, oida); expect(trozos[0][1]).toBe(trozos[1][0]);
});
test('sin detector de voz no falla ni escribe nada', async () => {
  const antes = process.env.BEAGU_WHISPER_DIR; process.env.BEAGU_WHISPER_DIR = 'Z:/no/existe';
  try { expect(VOZ.detector()).toBe(null); expect(await VOZ.asegurar('Z:/no', ['Z:/no/a.mp4'])).toBe(0); expect(VOZ.leer('Z:/no', 'Z:/no/a.mp4')).toBe(null); } finally { if (antes === undefined) delete process.env.BEAGU_WHISPER_DIR; else process.env.BEAGU_WHISPER_DIR = antes; }
});
