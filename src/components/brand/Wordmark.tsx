/**
 * Palabra de marca: «Destellos» en display fino + «NAILS» en mono
 * espaciado (eco de la lámina de identidad).
 */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span
      translate="no"
      className={`inline-flex flex-col leading-none ${className}`}
    >
      <span className="font-display text-2xl tracking-wide text-paper sm:text-[1.7rem]">
        Destellos
      </span>
      <span className="mt-1.5 font-mono text-[0.55rem] tracking-[0.5em] text-gold">
        NAILS
      </span>
    </span>
  );
}
