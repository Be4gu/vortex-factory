'use strict';
/* Los programas de whisper.cpp no abren archivos que estén en carpetas con tildes o eñes (C:\Users\José): reciben la ruta mal escrita y se cierran.
   Aquí se lanzan desde la carpeta temporal del trabajo, con las rutas contadas desde ella, y la de Whisper se alcanza por un enlace que se quita al acabar. */
const fs = require('node:fs');
const path = require('node:path');

const RARO = /[^\x00-\x7f]/;
/** `tmp`: la carpeta del trabajo; `whisper`: la de los modelos. -> { args, cwd, limpia }; con rutas normales no cambia nada (cwd: el que se le dé en `si`) */
function sinTildes(tmp, whisper, args, si) {
  if (!RARO.test(tmp + whisper + args.join(''))) return { args, cwd: si, limpia() {} };
  const enlace = path.join(tmp, 'w'); if (!fs.existsSync(enlace)) fs.symlinkSync(whisper, enlace, 'junction');
  const corta = a => { const x = String(a), de = (raiz, pre) => (x.toLowerCase().startsWith(raiz.toLowerCase() + path.sep) ? pre + x.slice(raiz.length + 1).replaceAll('\\', '/') : null); return de(whisper, 'w/') ?? de(tmp, '') ?? x; };
  return { args: args.map(corta), cwd: tmp, limpia() { try { fs.rmdirSync(enlace); } catch (e) { try { fs.unlinkSync(enlace); } catch (e2) { /* ya no estaba */ } } } }; // solo el enlace, nunca lo que hay detrás
}
module.exports = { sinTildes };
