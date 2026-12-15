/**
 * Arco de uña — la forma madre de la filosofía, como marca de agua
 * de trazo fino. Decorativo: siempre `aria-hidden`.
 */
export function NailArc({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 260"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        d="M6 258V120A94 94 0 0 1 194 120V258"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
