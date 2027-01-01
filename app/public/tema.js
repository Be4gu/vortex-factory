// El modo de color: claro, oscuro o automático (el de Windows). Se carga antes de pintar nada, para que no haya un destello del otro.
// El mismo archivo está en la pizarra y en Beagu Studio; como comparten dirección, al cambiarlo en una cambia en la otra.
(function () {
  var K = 'vortex-tema', oscuro = matchMedia('(prefers-color-scheme: dark)');
  function lee() { try { var t = localStorage.getItem(K); return t === 'claro' || t === 'oscuro' ? t : 'auto'; } catch (e) { return 'auto'; } }
  function pinta() { var t = lee(); document.documentElement.dataset.tema = t !== 'auto' ? t : oscuro.matches ? 'oscuro' : 'claro'; }
  pinta(); oscuro.addEventListener('change', pinta);
  addEventListener('storage', function (e) { if (e.key === K || e.key === null) pinta(); });
  window.vortexTema = { lee: lee, pon: function (t) { try { if (t === 'auto') localStorage.removeItem(K); else localStorage.setItem(K, t); } catch (e) { /* sin memoria */ } pinta(); } };
})();
