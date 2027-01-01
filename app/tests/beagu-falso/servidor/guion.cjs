const fs = require('node:fs'), path = require('node:path'), B = require('./brutos.cjs');
exports.archivo = (app, id) => path.join(B.dirDe(app, id), 'guion.json');
exports.resolver = (app, id, p) => {
  const f = B.leer(app, id), errores = [];
  const tramo = (x, donde) => {
    const pl = x.plano ? f.planos.find(q => q.id === x.plano) : f.planos.find(q => q.corto === x.clip && (q.frases || []).some(y => y.texto.includes(x.frase)));
    if (!pl) { errores.push(`${donde}: ${x.plano ? `no existe el plano «${x.plano}»` : `no encuentro «${x.frase}» en el clip ${x.clip}: copia la frase tal como sale en leer_brutos`}.`); return null; }
    const encima = (x.encima || []).map(e => { const q = f.planos.find(y => y.id === e.plano); if (!q) errores.push(`${donde}, encima: no existe el plano «${e.plano}».`); return q && { clip: q.clip, corto: q.corto, de: q.de, en: 0, dur: 2 }; }).filter(Boolean);
    return { clip: pl.clip, corto: pl.corto, de: pl.de, a: pl.a, trozos: [[pl.de, pl.a]], dur: pl.a - pl.de, texto: x.frase || '', ...(encima.length ? { encima } : {}), ...(x.rotulo ? { rotulo: x.rotulo } : {}), pide: x };
  };
  const hace = (l, donde) => (l || []).map((t, k) => tramo(t, `${donde}, tramo ${k + 1}`)).filter(Boolean), dur = l => l.reduce((s, t) => s + t.dur, 0);
  const ganchos = p.ganchos.map((g, i) => { const tramos = hace(g.tramos, `Gancho ${'ABC'[i]}`); if (!tramos.length) errores.push(`Gancho ${'ABC'[i]}: no tiene ningún tramo.`); return { id: 'ABC'[i], titulo: g.titulo, porque: g.porque, tramos, dur: dur(tramos), avisos: [] }; });
  const bloques = p.bloques.map((b, i) => { const tramos = hace(b.tramos, `Bloque ${i + 1}`); return { titulo: b.titulo, tramos, dur: dur(tramos) }; });
  return { errores, guion: { titulo: p.titulo, notas: p.notas, ganchos, bloques, elegido: null, dur: bloques.reduce((s, b) => s + b.dur, 0) } };
};
/** un trozo suelto, con sus segundos (lo usan los shorts) */
exports.resolverTramo = (x, f) => {
  const voz = f.clips.find(c => c.voz && c.nombre === x.clip); if (voz) return { tramo: { clip: voz.nombre, corto: voz.corto, de: x.de, a: x.a, trozos: [[x.de, x.a]], dur: x.a - x.de, texto: 'x', habla: true }, avisos: [] };
  const pl = x.plano ? f.planos.find(q => q.id === x.plano) : f.planos.find(q => q.corto === x.clip && (!x.frase || (q.frases || []).some(y => y.texto.includes(x.frase))));
  if (!pl) return { error: x.plano ? `no existe el plano «${x.plano}»` : `no encuentro «${x.frase}» en el clip ${x.clip}` };
  const de = x.de ?? pl.de, a = x.a ?? (x.seg ? de + x.seg : pl.a); return { tramo: { clip: pl.clip, corto: pl.corto, de, a, trozos: [[de, a]], dur: a - de, texto: x.frase || '', ...(x.frase ? { habla: true } : {}) }, avisos: [] };
};
exports.editar = (app, id, { elegido }) => { const g = B.leerJson(exports.archivo(app, id)); g.elegido = elegido; fs.writeFileSync(exports.archivo(app, id), JSON.stringify(g)); return g; };
exports.guardar = (app, id, p) => { const r = exports.resolver(app, id, p); if (!r.errores.length) fs.writeFileSync(exports.archivo(app, id), JSON.stringify(r.guion)); return r; };
