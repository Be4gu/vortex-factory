import { test, expect } from '@playwright/test';
import { acaba, afina, diPegado, empieza, pausaEntre, repara, sinPausas } from '../servidor/voz.mjs';

const w = (texto, desde, hasta) => ({ texto, desde, hasta });
// el caso real de Portugal: Whisper colgó «¿Nosotras» del final de «barbaridad»
const W = [w('locura,', 129.17, 129.68), w('qué', 130.54, 130.77), w('barbaridad.', 130.77, 131.026), w('¿Nosotras', 131.026, 131.23), w('tenemos', 133.73, 134.16), w('una', 134.16, 134.46), w('foto?', 134.46, 134.54)], V = [[129.25, 129.7], [130.59, 131.33], [132.99, 133.09], [133.76, 134.62]];

test('una palabra colgada del final de otra vuelve a su sitio, y la frase no se corta', () => {
  const R = repara(W, V); expect(R[2]).toMatchObject({ desde: 130.77, hasta: 131.33 }); expect(R[3].desde).toBe(132.99); expect(R[6].hasta).toBe(134.62); expect(W[2].hasta).toBe(131.026); expect(repara(W, null)).toEqual(W);
  const { trozos, pegado } = afina([[129.05, 131.1]], R, V); expect(pegado).toBe(null); expect(trozos).toEqual([[129.05, 131.51]]); expect(afina([[129.05, 131.1]], R, V, { pausa: .35 }).trozos).toEqual([[129.05, 129.88], [130.51, 131.51]]); expect(afina([[1, 2]], R, null)).toEqual({ trozos: [[1, 2]], pegado: null });
  expect(pausaEntre(R[2], R[3], V)).toBe(true); expect(pausaEntre(R[1], R[2], V)).toBe(false);
});

test('donde se habla de seguido no hay corte limpio, y se dice hasta dónde hay que llegar', () => {
  const P = [w('por', 1, 1.2), w('el', 1.2, 1.3), w('tiempo,', 1.3, 1.8), w('aunque', 1.8, 2.1), w('estaba', 2.1, 2.6), w('lloviendo', 2.6, 3.2)], voz = [[1, 3.2]], { trozos, pegado } = afina([[.9, 1.8]], P, voz); expect(trozos).toEqual([[.9, 1.86]]); expect(diPegado('Trozo 1', pegado)).toEqual(['Trozo 1: «…por el tiempo,» va pegado a «aunque estaba lloviendo», sin silencio en medio. Alarga la frase hasta ahí o acábala antes, donde haya un ‖.']);
  expect(acaba(2.9, voz)).toEqual({ t: 3.38, limpio: true }); expect(empieza(1.2, voz)).toEqual({ t: .92, limpio: true }); expect(empieza(1.8, voz).limpio).toBe(false); expect(acaba(5, voz)).toEqual({ t: 5.18, limpio: true });
  expect(sinPausas(0, 10, [[1, 2], [2.2, 3], [6, 9]], .35)).toEqual([[0, 3.18], [5.92, 10]]); const dos = afina([[.9, 1.8], [1.8, 3.3]], P, voz).trozos; expect(dos[0][1]).toBe(dos[1][0]); // seguidos: ni se repite ni falta sonido
});
