import localFont from "next/font/local";

/**
 * Tipografías de la marca (archivos OFL en `src/app/fonts/`).
 * Filosofía «Lustre Silencioso»: display fino, serif de acento y mono clínico.
 * Se cargan con `next/font/local` para un build determinista, sin red.
 */

/** Display — palabra de marca y titulares (Italiana, SIL OFL). */
export const displayFace = localFont({
  src: "./fonts/Italiana-Regular.ttf",
  weight: "400",
  style: "normal",
  variable: "--font-display-face",
  display: "swap",
  fallback: ["Georgia", "serif"],
  adjustFontFallback: false,
});

/** Serif de acento — subtítulos y citas (Instrument Serif, SIL OFL). */
export const accentFace = localFont({
  src: [
    { path: "./fonts/InstrumentSerif-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/InstrumentSerif-Italic.ttf", weight: "400", style: "italic" },
  ],
  variable: "--font-serif-face",
  display: "swap",
  fallback: ["Georgia", "serif"],
  adjustFontFallback: false,
});

/** Mono — etiquetas, cifras y códigos (Geist Mono, SIL OFL). */
export const monoFace = localFont({
  src: [
    { path: "./fonts/GeistMono-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/GeistMono-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-mono-geist",
  display: "swap",
  fallback: ["ui-monospace", "monospace"],
  adjustFontFallback: false,
});
