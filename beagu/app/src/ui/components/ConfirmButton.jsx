import { useEffect, useState } from 'preact/hooks';

/* Botón de acción destructiva con confirmación en dos pulsaciones (M11):
   la primera cambia el texto a `confirmLabel`; si no se vuelve a pulsar en `timeout` ms, vuelve a su estado. */
function ConfirmButton({ label, confirmLabel = '¿Seguro?', onConfirm, class: cls = 'btn', timeout = 3000, stopPropagation = false }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), timeout);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" class={cls} aria-live="polite" onClick={e => {
      if (stopPropagation) e.stopPropagation();
      if (!armed) { setArmed(true); return; }
      setArmed(false); onConfirm();
    }}>{armed ? confirmLabel : label}</button>
  );
}

export { ConfirmButton };
