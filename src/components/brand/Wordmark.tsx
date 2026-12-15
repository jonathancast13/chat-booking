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
      {/* Escala: ~56 % del h1 en móvil y ~58 % en escritorio, para que el
          logo crezca sin competir con «Tus uñas, a tu hora». */}
      <span className="font-display text-[1.9rem] tracking-wide text-paper sm:text-[2.6rem]">
        Destellos
      </span>
      <span className="mt-2 font-mono text-[0.62rem] tracking-[0.5em] text-gold">
        NAILS
      </span>
    </span>
  );
}
