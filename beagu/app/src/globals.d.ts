// Globales que existen en tiempo de ejecución pero no en los tipos del DOM.
interface Window {
  /** JSZip, cargado bajo demanda desde public/jszip.min.js */
  JSZip?: any;
  /** API de claude.ai cuando la app se abre como artifact (descargas) */
  claude?: { use(capability: string): Promise<any> };
}
declare const JSZip: any;
/** workers de Vite empaquetados dentro del propio JS (también en la versión de un solo archivo) */
declare module '*?worker&inline' { const WorkerCtor: { new (): Worker }; export default WorkerCtor; }
