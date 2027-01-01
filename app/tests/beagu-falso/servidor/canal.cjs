// Beagu Studio de mentira para las pruebas: las mismas funciones que usa la pizarra, con datos puestos a mano (tests/base.mjs).
const fs = require('node:fs'), path = require('node:path');
exports.SUBCARPETAS = { brutos: '01 Brutos', final: '03 Final' };
exports.existe = r => fs.existsSync(r);
exports.listarShorts = r => { try { return fs.readdirSync(path.join(r, 'Shorts'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => ({ nombre: 'Shorts · ' + d.name, ruta: path.join(r, 'Shorts', d.name), corto: true })); } catch { return []; } };
exports.listarVideos = r => fs.readdirSync(r).filter(n => /^\d{4}-\d{2} /.test(n)).map(nombre => ({ nombre, ruta: path.join(r, nombre) }));
