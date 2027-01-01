// Lo que se lleva a DaVinci: dónde cae cada cosa, con qué volumen, y el programa del menú en un DaVinci de mentira.
import { dondeBeagu } from '../servidor/beagu.mjs';
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { calla, comoElBorrador, conExtra, filas, reloj, suena } from '../servidor/davinci-monta.mjs';

const FPS = 30000 / 1001, LUA = path.join(process.env.ProgramFiles || '', 'Blackmagic Design', 'DaVinci Resolve', 'fuscript.exe'), REAL = path.join(dondeBeagu(), 'servidor', 'davinci.cjs');
const trozo = (dur, mas) => ({ clip: 'a', de: 0, dur, encima: [], efecto: null, ...mas }), enV1 = T => { let en = 0; return T.map(t => { const dur = Math.round(t.dur * FPS), c = { info: { audio: { canales: 2 } }, src: 0, dur, en }; en += dur; return c; }); };

test('lo de encima cae en el mismo fotograma que en el borrador, aunque haya muchos cortes', () => {
  const T = Array.from({ length: 200 }, () => trozo(1.016)), v1 = enV1(T), f = reloj(T, v1, FPS); expect(f(0)).toBe(0); expect(f(1.016 * 100)).toBe(v1[100].en); expect(f(1.016 * 100 + .5)).toBe(v1[100].en + 15); expect(f(1e6)).toBe(v1.at(-1).en + v1.at(-1).dur); expect(() => reloj(T, v1.slice(1), FPS)).toThrow(/trozos/);
});

test('tapar un taco al principio no corre lo que va detrás', () => {
  const T = Array.from({ length: 6 }, () => trozo(4)), p = { v1: enV1(T), trans: [] }, f = reloj(T, p.v1, FPS), antes = [1, 9, 14, 23].map(f); calla(p, [[30, 40], [130, 140]]); expect(p.v1).toHaveLength(10); expect([1, 9, 14, 23].map(f)).toEqual(antes); expect(f(14)).toBe(420);
});

test('los tacos se quedan sin sonido, y las transiciones y los acercamientos siguen en su sitio', () => {
  const z = { de: 1, a: .8, centro: () => [0, 0] }, c = (en, dur, mas) => ({ info: { audio: {} }, src: 100, en, dur, ...mas }), p = calla({ v1: [c(0, 100, { zoom: z }), c(100, 50)], trans: [{ pista: 1, n: 1, lado: 'start' }, { pista: 2, n: 1 }] }, [[40, 60], [100, 110]]);
  expect(p.v1.map(x => [x.en, x.dur, x.src, !!x.info.audio])).toEqual([[0, 40, 100, true], [40, 20, 140, false], [60, 40, 160, true], [100, 10, 100, false], [110, 40, 110, true]]); expect(p.trans.map(t => t.n)).toEqual([3, 1]); expect(p.v1.slice(0, 3).map(x => [x.zoom.de, +x.zoom.a.toFixed(3)])).toEqual([[1, .92], [.92, +(.92 - .04).toFixed(3)], [expect.closeTo(.88), .8]]);
  const g = comoElBorrador([{ zoom: { fijo: 1.14 } }, { zoom: { fijo: 1.14 } }, { zoom: z }], [trozo(2), trozo(2, { efecto: 'golpe', zoom: 1.5 }), trozo(2, { efecto: 'acercar' })], new Map([['a@0', [.6, .3]]])); expect(g).toEqual([{}, { zoom: { fijo: 1.5, x: -.05, y: -.1 } }, { zoom: z }]);
});

test('la música baja donde habla, dos canciones se cruzan y los efectos van aparte', () => {
  const C = [{ nombre: 'A', archivo: 'a.mp3', dur: 200, iguala: 1 }, { nombre: 'B', archivo: 'b.mp3', dur: 200 }], T = [trozo(40, { musica: 'A', voz: [[0, 10], [30, 40]] }), trozo(30, { musica: 'B', voz: [[0, 30]] })], s = { nombre: 'pop', archivo: 'pop.mp3', dur: .5, db: -6 };
  const S = suena({ trozos: T, canciones: C, niveles: { bajo: -21, alto: -7 }, efectos: [{ s, t: 5, dur: .5 }, { s, t: 5.2, dur: .5 }], cuando: t => Math.round(t * FPS), fps: FPS }); expect(S.archivos).toEqual(['a.mp3', 'b.mp3', 'pop.mp3']); expect(S.pistas.map(p => p.nombre)).toEqual(['Música 1', 'Música 2', 'Efectos 1', 'Efectos 2']); const [a, b] = S.pistas.map(p => p.clips);
  expect(a.map(x => x.db)).toEqual([-20, -6, -20]); expect(a.map(x => !!x.une)).toEqual([false, true, true]); expect(a[1].en).toBe(a[0].en + a[0].dur); expect(a[1].de).toBe(a[0].dur); expect(a[2].en + a[2].dur).toBeGreaterThan(b[0].en + 40); expect(a[2].sale).toBe(48); expect(b).toMatchObject([{ f: 2, en: 1199, de: 0, db: -21, entra: 24, sale: 90 }]);
  expect(suena({ trozos: T, cuando: t => t, fps: FPS })).toEqual({ archivos: [], pistas: [], canciones: 0 }); expect(filas([{ en: 0, largo: 5 }, { en: 3, largo: 5 }, { en: 5, largo: 5 }]).map(f => f.map(x => x.en))).toEqual([[0, 5], [3]]);
});

/** ejecuta el programa de verdad de Beagu Studio, con lo de la pizarra dentro, en un DaVinci de mentira */
function lanza(P, globales = '') {
  const D = createRequire(REAL)(REAL), info = { file: 'C:\\ñ\\a.mp4', nombre: 'a.mp4', dur: 60, fps: FPS, w: 1920, h: 1080, audio: { canales: 2 }, tc: 0, frames: 1798 }, p = D.planear([{ clip: 'a', de: 0, a: 4, dur: 4, trozos: [[0, 2], [10, 12]], texto: '' }], new Map([['a', info]]), { titulo: 'T' }), d = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-lua-')), f = path.join(d, 'p.lua');
  try { fs.writeFileSync(f, `CORTES, ENCIMA = 2, 0\n${globales}\n${fs.readFileSync(path.join(import.meta.dirname, 'davinci-falso.lua'), 'utf8')}\ndo\n${conExtra(D.script(p, 'C:\\ñ\\m.otio'), D.lua, P)}\nend\nvolcar()\n`); const r = spawnSync(LUA, ['-q', '-l', 'lua', f], { encoding: 'utf8', timeout: 20000 }); return (r.stdout + r.stderr).split(/\r?\n/).filter(Boolean); } finally { fs.rmSync(d, { recursive: true, force: true }); }
}
const P = { archivos: ['C:\\ñ\\Rótulo.mov', 'C:\\m\\a.mp3'], rotulos: 1, pistas: [{ tipo: 'video', nombre: 'Rótulos y mapa', clips: [{ f: 1, nombre: 'Rótulo', en: 30 }] }, { tipo: 'audio', nombre: 'Música', clips: [{ f: 2, nombre: 'A', en: 0, de: 0, dur: 60, db: -21, entra: 12 }, { f: 2, nombre: 'A', en: 60, de: 60, dur: 60, db: -7, sale: 48, une: 15 }] }] };
test('el programa pone cada cosa en su pista, con su volumen y su duración exacta', () => {
  test.skip(!fs.existsSync(LUA) || !fs.existsSync(REAL), 'hacen falta DaVinci y Beagu Studio en este ordenador');
  for (const g of ['', 'INCLUYE = true']) { const l = lanza(P, g); expect(l.filter(x => x.startsWith('CLIP'))).toEqual(['CLIP|video|3|30|100|||||C:\\ñ\\Rótulo.mov', 'CLIP|audio|2|0|60|0|-21|12|0|C:\\m\\a.mp3', 'CLIP|audio|2|60|60|60|-7|0|48|C:\\m\\a.mp3']); expect(l).toContain('PISTA|audio|2|Música'); expect(l).toContain('TRANS|Cross Fade 0 dB|start|15|60|2'); expect(l.find(x => x.startsWith('DICE'))).toContain('1 rótulos'); expect(l).not.toContain('CONSOLA'); }
});
test('si algo no entra o no se puede bajar la música, se dice y no suena de más', () => {
  test.skip(!fs.existsSync(LUA) || !fs.existsSync(REAL), 'hacen falta DaVinci y Beagu Studio en este ordenador');
  const a = lanza(P, 'FALTA = "Rótulo"'); expect(a).toContain('MARCA|30|Red|Falta: Rótulos y mapa|Rótulo'); expect(a.join()).toContain('faltan 1 de 1'); expect(a).toContain('CONSOLA'); const b = lanza(P, 'FALLA_VOLUMEN = true'); expect(b).toContain('APAGA|audio|2|false'); expect(b.join()).toContain('ponle tú el volumen');
  expect(() => conExtra('otra cosa', x => x, P)).toThrow(/ha cambiado/);
});
