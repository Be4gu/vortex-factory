const fs = require('node:fs'), path = require('node:path');
const dir = app => path.join(app, 'medios', 'brutos'), leerJson = (f, si = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return si; } };
const dirDe = (app, id) => path.join(dir(app), id), medidas = (app, id) => leerJson(path.join(dirDe(app, id), 'medidas.json'));
exports.TIPOS = { camara: 'Hablando a cámara', voz: 'Voz sobre paisaje', fijo: 'Plano fijo', movimiento: 'En movimiento', sinhablar: 'Sales tú, sin hablar' };
exports.HABLA = new Set(['camara', 'voz']); exports.leerJson = leerJson; exports.escribir = (f, o) => fs.writeFileSync(f, JSON.stringify(o)); exports.dirDe = dirDe;
exports.videosDe = d => fs.readdirSync(d).filter(f => /\.mp4$/.test(f));
exports.fichaDe = d => ({ id: (path.basename(d) === '01 Brutos' ? path.basename(path.dirname(d)) : 'Shorts · ' + path.basename(d)).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') });
exports.fichas = app => { let l = []; try { l = fs.readdirSync(dir(app)); } catch { /* sin fichas */ } return l.map(id => { const m = medidas(app, id); return m && { id, nombre: m.nombre, clips: m.clips.length, dur: m.clips.reduce((s, c) => s + c.dur, 0) }; }).filter(Boolean); };
exports.sello = (app, id) => ['medidas.json', 'guion.json'].map(f => { try { return fs.statSync(path.join(dirDe(app, id), f)).mtimeMs; } catch { return 0; } }).join('-');
exports.transcripcion = (app, f) => leerJson(f + '.json'); // solo la voz en off la tiene
exports.leer = (app, id) => { const m = medidas(app, id), resumen = {}; for (const k of Object.keys(exports.TIPOS)) { const l = m.planos.filter(p => p.tipo === k); resumen[k] = { n: l.length, seg: l.reduce((s, p) => s + p.a - p.de, 0) }; } return { id, ...m, dur: m.clips.reduce((s, c) => s + c.dur, 0), resumen }; };
