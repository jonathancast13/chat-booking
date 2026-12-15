/**
 * Destello de cuatro puntas — acento de luz de la marca.
 * Decorativo: siempre `aria-hidden` (la información vive en el diseño).
 */
export function Sparkle({
  size = 16,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        d="M50 0C54 38 62 46 100 50C62 54 54 62 50 100C46 62 38 54 0 50C38 46 46 38 50 0Z"
        fill="currentColor"
      />
    </svg>
  );
}
