// Los programas que usa la app y que no van en el instalador, porque pesan mucho o porque son de otros: ffmpeg, Python con OpenCV, Whisper y yt-dlp.
// Se bajan de su sitio oficial cuando alguien pulsa «Preparar», se comprueba su huella SHA-256 y se dejan en herramientas/ de Beagu Studio, sin instalar nada en Windows.
// Si el ordenador ya los tiene, se usan los suyos y no se baja nada.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { Fallo } from './notas.mjs';
import { ytdlp } from './estudia.mjs';
import { hayClaude } from './claude.mjs';

const E = process.env, WIN = E.SystemRoot || 'C:\\Windows', TAR = path.join(WIN, 'System32', 'tar.exe'), MB = 1e6;
const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/', WH = 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/', PYPI = 'https://files.pythonhosted.org/packages/';
/** cada pieza: de dónde sale, cuánto ocupa y su huella. `pon`: qué se hace con ella. Para cambiar de versión hay que cambiar las tres cosas */
export const PIEZAS = {
  ffmpeg: { url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip', bytes: 114768076, sha: '60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba', pon: 'ffmpeg' },
  python: { url: 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip', bytes: 11133606, sha: '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3', pon: 'python' },
  numpy: { url: PYPI + '12/33/fefe62073dc8acfd0f2b9ed7c003af2f50aa61555e113e6db02b8f79f145/numpy-2.5.4-cp312-cp312-win_amd64.whl', bytes: 12573091, sha: 'a7b1b6353e36a7e50de2973a38d705c88ee93adcf120673cee7f45a4a3fa223a', pon: 'paquete' },
  opencv: { url: PYPI + 'b8/88/763b967f7efd7226b82c9fae16d560cba049b1f0c036647e65c610fd636e/opencv_python_headless-5.0.0.93-cp37-abi3-win_amd64.whl', bytes: 43825962, sha: '829717b6a95554f273e49e357cee3b3a2a26b6f4842fbc1bed2b45bdd8f87e0e', pon: 'paquete' },
  whisper: { url: WH + 'whisper-bin-x64.zip', bytes: 8194445, sha: '49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a', pon: 'whisper', en: 'cpu' },
  grafica: { url: WH + 'whisper-cublas-12.4.0-bin-x64.zip', bytes: 670611449, sha: '443110ddaad70d4290ab2e77179e31cf712035bbc4fad56bb4519a90c917b39c', pon: 'whisper', en: 'cuda' },
  voz: { url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin', bytes: 885098, sha: '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf', pon: 'modelo' },
  ligero: { url: HF + 'ggml-small.bin', bytes: 487601967, sha: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b', pon: 'modelo' },
  preciso: { url: HF + 'ggml-large-v3.bin', bytes: 3095033483, sha: '64d182b440b98d5203c4f9bd541544d84c605196c4f7b845dfa11fb23594d1e2', pon: 'modelo' },
  // sin huella: siempre el último, porque YouTube cambia a menudo y uno viejo deja de funcionar. Se comprueba con la lista que publican ellos al lado
  ytdlp: { url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', bytes: 23.7 * MB, lista: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS', pon: 'ytdlp' },
  // de Microsoft; cambia sin avisar, así que se comprueba la firma digital
  windows: { url: 'https://aka.ms/vs/17/release/vc_redist.x64.exe', bytes: 25 * MB, firma: 'Microsoft Corporation', pon: 'windows' },
};
if (E.VORTEX_PIEZAS) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(E.VORTEX_PIEZAS, 'utf8')))) PIEZAS[k] = { ...PIEZAS[k], ...v }; // las de mentira de las pruebas

/** qué son para quien la usa. Los que no son `opcional` hacen falta para montar */
const LISTA = [
  { id: 'video', nombre: 'Motor de vídeo', para: 'Lee, corta y monta tus vídeos.', de: 'FFmpeg' },
  { id: 'mirar', nombre: 'Análisis de imagen', para: 'Separa los brutos por planos y encuentra las caras.', de: 'Python y OpenCV' },
  { id: 'escuchar', nombre: 'Transcripción', para: 'Pasa a texto lo que dices. Tus vídeos no salen de tu ordenador.', de: 'Whisper' },
  { id: 'estudiar', nombre: 'Aprender de otros vídeos', para: 'Mira cómo está montado un vídeo de YouTube. Lo baja en pequeño y lo borra al acabar.', de: 'yt-dlp', opcional: true },
];
const existe = f => { try { return fs.statSync(f).size > 0; } catch { return false; } };
/** lo que Whisper necesita de Windows y no trae todo el mundo */
const faltaWindows = () => (E.VORTEX_SIN_VC ? E.VORTEX_SIN_VC === '1' && !existe(E.VORTEX_SIN_VC_HECHO || '') : ['msvcp140.dll', 'vcruntime140_1.dll', 'vcomp140.dll'].some(f => !existe(path.join(WIN, 'System32', f))));
export const hayGrafica = () => (E.VORTEX_GRAFICA ? E.VORTEX_GRAFICA === '1' : existe(path.join(WIN, 'System32', 'nvidia-smi.exe')));

const corre = (exe, args, o = {}) => new Promise(si => { let s = ''; const p = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...o }); for (const c of [p.stdout, p.stderr]) c.on('data', d => { s = (s + d).slice(-4000); }); p.on('error', e => si({ ok: false, s: e.message })); p.on('close', c => si({ ok: c === 0, codigo: c, s })); });
const huella = async f => { const h = crypto.createHash('sha256'); await pipeline(fs.createReadStream(f), h); return h.digest('hex'); };
const mudo = () => {};

export class Programas {
  constructor({ avisa, app }) { Object.assign(this, { avisa, app, cola: [], ahora: null, mal: {}, sabe: null }); }
  dir(...x) { return path.join(this.app(), 'herramientas', ...x); }
  /** le dice al resto de la app dónde están los que ha bajado. Los que ya tenía el ordenador se encuentran solos */
  aplica() {
    for (const [k, ...f] of [['BEAGU_FFMPEG', 'ffmpeg', 'ffmpeg.exe'], ['BEAGU_PYTHON', 'python', 'python.exe'], ['PIZARRA_YTDLP', 'yt-dlp.exe']]) if (!E[k] && existe(this.dir(...f))) E[k] = this.dir(...f);
  }
  /** cuáles están: { video, mirar, escuchar, estudiar, claude }. Se recuerda hasta que se instala otro */
  async mira() {
    if (this.sabe) return this.sabe; this.aplica(); const app = this.app(), f = path.join(app, 'servidor', 'brutos.cjs'); if (!fs.existsSync(f)) return { video: false, mirar: false, escuchar: false, estudiar: false, claude: hayClaude(), sinBeagu: true };
    const r = createRequire(f), prueba = async h => { try { return !!(await h()); } catch { return false; } };
    const [video, mirar] = await Promise.all([prueba(() => r('./ffmpeg.cjs').findFfmpeg()), prueba(() => r('./brutos.cjs').detector(app))]);
    return (this.sabe = { video, mirar, escuchar: await prueba(() => r('./whisper.cjs').estado().listo), estudiar: await prueba(() => ytdlp()), claude: hayClaude(), modelo: await prueba(() => r('./whisper.cjs').instalado().modelo) ? path.basename(r('./whisper.cjs').instalado().modelo) : '' });
  }
  get trabajo() { return !!this.ahora; }
  /** las piezas que hacen falta para un programa, sin contar lo que ya está */
  piezas(id, o = {}) {
    if (id === 'video') return ['ffmpeg']; if (id === 'mirar') return ['python', 'numpy', 'opencv']; if (id === 'estudiar') return ['ytdlp'];
    const w = this.dir('whisper'), modelo = o.modelo === 'preciso' ? 'preciso' : 'ligero';
    return [...(faltaWindows() ? ['windows'] : []), ...(existe(path.join(w, 'cpu', 'Release', 'whisper-cli.exe')) ? [] : ['whisper']), ...(o.grafica && !existe(path.join(w, 'cuda', 'Release', 'whisper-cli.exe')) ? ['grafica'] : []), ...['voz', modelo].filter(k => !existe(path.join(w, path.basename(PIEZAS[k].url))))];
  }
  peso(id, o) { return this.piezas(id, o).reduce((s, k) => s + PIEZAS[k].bytes, 0); }
  async estado() {
    const hay = await this.mira(); let libre = null; try { const s = await fsp.statfs(this.app()); libre = s.bavail * s.bsize; } catch { /* no se sabe */ }
    return { claude: hay.claude, sinBeagu: !!hay.sinBeagu, libre, grafica: hayGrafica(), windows: faltaWindows(), lista: LISTA.map(p => ({ ...p, hay: hay[p.id], bytes: this.peso(p.id), ...(p.id === 'escuchar' ? { modelo: hay.modelo || '', pesos: { ligero: this.peso('escuchar'), preciso: this.peso('escuchar', { modelo: 'preciso' }), grafica: PIEZAS.grafica.bytes } } : {}), ...(this.mal[p.id] ? { mal: this.mal[p.id] } : {}), ...(this.ahora?.id === p.id ? { va: { hecho: this.ahora.hecho, total: this.ahora.total, que: this.ahora.que } } : this.cola.some(c => c.id === p.id) ? { espera: true } : {}) })) };
  }
  cuenta(ya = false) { const t = Date.now(); if (!ya && t - (this.dicho || 0) < 400) return; this.dicho = t; this.estado().then(e => this.avisa('programas', e), mudo); }

  /** pone en la cola uno o varios programas: [{ id, modelo, grafica }] */
  async empieza(l) {
    const hay = await this.mira(); if (hay.sinBeagu) throw new Fallo(404, 'No encuentro Beagu Studio en este ordenador.');
    for (const { id, modelo, grafica } of Array.isArray(l) ? l.slice(0, 8) : []) { if (!LISTA.some(p => p.id === id)) throw new Fallo(400, 'No conozco ese programa.'); if (this.ahora?.id === id || this.cola.some(c => c.id === id)) continue; delete this.mal[id]; this.cola.push({ id, modelo: modelo === 'preciso' ? 'preciso' : 'ligero', grafica: grafica === true && hayGrafica() }); }
    const bytes = this.cola.reduce((s, c) => s + this.peso(c.id, c), 0); let libre = Infinity; try { const s = await fsp.statfs(this.app()); libre = s.bavail * s.bsize; } catch { /* no se sabe */ }
    if (libre < bytes * 2.2) { this.cola = []; throw new Fallo(409, `No hay sitio en el disco. Hacen falta unos ${Math.ceil(bytes * 2.2 / 1e9)} GB libres.`); } // lo bajado y lo descomprimido están a la vez un momento
    if (!this.ahora) this.sigue(); else this.cuenta(true);
  }
  para() { this.cola = []; this.ahora?.ctl.abort(); }
  async sigue() {
    const c = this.cola.shift(); if (!c) { this.ahora = null; return this.cuenta(true); }
    const l = this.piezas(c.id, c), a = this.ahora = { id: c.id, hecho: 0, total: Math.max(1, l.reduce((s, k) => s + PIEZAS[k].bytes, 0)), que: 'Empezando', ctl: new AbortController() }; this.cuenta(true);
    try { let antes = 0; for (const k of l) { await this.pieza(k, a, antes); antes += PIEZAS[k].bytes; a.hecho = antes; } a.que = 'Comprobando'; this.sabe = null; this.cuenta(true); if (!(await this.mira())[c.id]) throw new Error('SIN_ARRANCAR'); }
    catch (e) { if (!a.ctl.signal.aborted) { console.error(new Date().toISOString(), 'Al preparar', c.id, e); this.mal[c.id] = porque(e); } this.sabe = null; }
    this.ahora = null; return this.sigue();
  }
  /** baja una pieza (sigue donde se quedó), comprueba que es la buena y la pone en su sitio */
  async pieza(k, a, antes) {
    const P = PIEZAS[k], bajadas = this.dir('descargas'), nombre = path.basename(new URL(P.url).pathname), f = path.join(bajadas, nombre), parte = f + '.part', { signal } = a.ctl; await fsp.mkdir(bajadas, { recursive: true });
    const cuentaBytes = n => { a.hecho = antes + Math.min(n, P.bytes); a.que = 'Bajando'; this.cuenta(); };
    let ya = 0; try { ya = (await fsp.stat(parte)).size; } catch { /* de cero */ } if (!P.sha || ya > P.bytes) { await fsp.rm(parte, { force: true }); ya = 0; }
    if (!P.sha || ya < P.bytes) {
      let quieto; const alto = new AbortController(), vigila = () => { clearTimeout(quieto); quieto = setTimeout(() => alto.abort(new Error('SIN_RED')), 45000); }, s = AbortSignal.any([signal, alto.signal]); vigila();
      try {
        const r = await fetch(P.url, { signal: s, headers: ya ? { range: `bytes=${ya}-` } : {} }); if (!r.ok) throw new Error(`HTTP ${r.status}`); if (ya && r.status !== 206) { ya = 0; await fsp.rm(parte, { force: true }); }
        const mide = async function* (o) { for await (const b of o) { ya += b.length; vigila(); cuentaBytes(ya); yield b; } }; await pipeline(Readable.fromWeb(r.body), mide, fs.createWriteStream(parte, { flags: ya ? 'a' : 'w' }), { signal: s });
      } catch (e) { throw alto.signal.aborted && !signal.aborted ? new Error('SIN_RED') : e; } finally { clearTimeout(quieto); }
    }
    a.que = 'Comprobando'; this.cuenta(true); let sha = P.sha;
    if (P.lista) { const t = await fetch(P.lista, { signal }).then(r => (r.ok ? r.text() : '')); sha = t.split('\n').map(x => x.trim().split(/\s+\*?/)).find(x => x[1] === nombre)?.[0]; if (!sha) throw new Error('SIN_HUELLA'); }
    if (sha && (await huella(parte)) !== sha.toLowerCase()) { await fsp.rm(parte, { force: true }); throw new Error('OTRA_HUELLA'); }
    await fsp.rm(f, { force: true }); await fsp.rename(parte, f);
    if (P.firma) { const r = await corre('powershell.exe', ['-NoProfile', '-Command', '$s = Get-AuthenticodeSignature -LiteralPath $env:VORTEX_ARCHIVO; if ($s.Status -eq "Valid") { [Console]::Write($s.SignerCertificate.Subject) }'], { env: { ...E, VORTEX_ARCHIVO: f } }); if (!r.ok || !r.s.includes(`O=${P.firma}`)) { await fsp.rm(f, { force: true }); throw new Error('OTRA_HUELLA'); } }
    signal.throwIfAborted(); a.que = 'Instalando'; this.cuenta(true); await this[P.pon](f, P); await fsp.rm(f, { force: true });
  }
  /** descomprime en una carpeta nueva y la cambia por la de antes de golpe: si algo falla, no queda una a medias */
  async abre(f, destino, dentro = '') {
    const tmp = destino + '.nueva'; await fsp.rm(tmp, { recursive: true, force: true }); await fsp.mkdir(tmp, { recursive: true });
    const r = await corre(TAR, ['-xf', f, '-C', tmp]); if (!r.ok) throw new Error('No se puede descomprimir: ' + r.s);
    await fsp.rm(destino, { recursive: true, force: true, maxRetries: 5 }); if (!dentro) await fsp.rename(tmp, destino); else { const [d] = (await fsp.readdir(tmp)).filter(x => x.startsWith(dentro)); await fsp.rename(path.join(tmp, d), destino); await fsp.rm(tmp, { recursive: true, force: true }); }
  }
  async ffmpeg(f) {
    const tmp = this.dir('ffmpeg.todo'); await this.abre(f, tmp, 'ffmpeg'); const d = this.dir('ffmpeg'); await fsp.rm(d, { recursive: true, force: true }); await fsp.mkdir(d, { recursive: true });
    for (const x of ['bin/ffmpeg.exe', 'bin/ffprobe.exe', 'LICENSE', 'README.txt']) await fsp.rename(path.join(tmp, x), path.join(d, path.basename(x))).catch(e => { if (/exe$/.test(x)) throw e; }); await fsp.rm(tmp, { recursive: true, force: true });
  }
  /** el Python portátil solo mira en las carpetas que dice su ._pth */
  async python(f) { const d = this.dir('python'); await this.abre(f, d); const l = (await fsp.readdir(d)).find(x => /^python\d+\._pth$/.test(x)); await fsp.appendFile(path.join(d, l), '\r\nLib\\site-packages\r\n'); await fsp.mkdir(path.join(d, 'Lib', 'site-packages'), { recursive: true }); }
  async paquete(f) { const r = await corre(TAR, ['-xf', f, '-C', this.dir('python', 'Lib', 'site-packages')]); if (!r.ok) throw new Error('No se puede descomprimir: ' + r.s); }
  async whisper(f, P) { await fsp.mkdir(this.dir('whisper'), { recursive: true }); await this.abre(f, this.dir('whisper', P.en)); }
  async modelo(f) { await fsp.mkdir(this.dir('whisper'), { recursive: true }); await fsp.rename(f, this.dir('whisper', path.basename(f))); }
  async ytdlp(f) { await fsp.rename(f, this.dir('yt-dlp.exe')); }
  /** Windows pide permiso: es lo único que se instala en el ordenador */
  async windows(f) { const r = E.VORTEX_SIN_VC ? await corre(process.execPath, [f]) : await corre('powershell.exe', ['-NoProfile', '-Command', 'try { $p = Start-Process -FilePath $env:VORTEX_ARCHIVO -ArgumentList "/install","/passive","/norestart" -Verb RunAs -Wait -PassThru; exit $p.ExitCode } catch { exit 1223 }'], { env: { ...E, VORTEX_ARCHIVO: f } }); if (!r.ok && ![1638, 3010].includes(r.codigo)) throw new Error(r.codigo === 1223 ? 'SIN_PERMISO' : 'Los componentes de Microsoft no se han instalado: ' + r.codigo); }
}
const FALLOS = [[/SIN_RED|fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|terminated|other side closed/i, 'Se ha cortado la conexión. Pulsa otra vez y sigue donde estaba.'], [/OTRA_HUELLA|SIN_HUELLA/, 'Lo que ha llegado no es el archivo oficial, así que lo he borrado. Prueba otra vez.'], [/SIN_PERMISO/, 'Windows ha pedido permiso y no se lo has dado. Sin esos componentes de Microsoft, la transcripción no arranca.'], [/SIN_ARRANCAR/, 'Está bajado, pero no arranca. Puede que lo haya bloqueado el antivirus.'], [/ENOSPC/, 'No hay sitio en el disco.'], [/HTTP \d+/, 'La página de donde se baja no contesta ahora. Prueba más tarde.']];
const porque = e => { const t = `${e?.message} ${e?.cause?.message || ''} ${e?.code || ''} ${e?.cause?.code || ''}`; return FALLOS.find(([re]) => re.test(t))?.[1] || 'No se ha podido preparar. Prueba otra vez.'; };
