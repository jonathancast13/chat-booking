import { Sparkle } from "./Sparkle";

/**
 * Palabra de marca del diseño «Atención que se siente»: destello de la casa
 * + «destellos» en editorial y «NAILS STUDIO» espaciado en sans.
 */
export function Wordmark({
  small = false,
  className = "",
}: {
  small?: boolean;
  className?: string;
}) {
  return (
    <span translate="no" className={`brand ${small ? "brand-small" : ""} ${className}`}>
      <Sparkle size={small ? 28 : 35} className="brand-icon" />
      <span>
        <span className="brand-name">destellos</span>
        <span className="brand-sub">Nails Studio</span>
      </span>
    </span>
  );
}
