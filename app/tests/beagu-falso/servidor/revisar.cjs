const fs = require('node:fs'), path = require('node:path');
exports.finales = (app, d) => { let l = []; try { l = fs.readdirSync(d).filter(f => /\.mp4$/.test(f)); } catch { /* sin final */ } return l.map(archivo => ({ archivo, id: archivo, revisado: fs.existsSync(path.join(app, 'medios', 'revisiones', `${archivo}.json`)) })); };
exports.informe = (app, id) => ({ resumen: JSON.parse(fs.readFileSync(path.join(app, 'medios', 'revisiones', `${id}.json`), 'utf8')) });
