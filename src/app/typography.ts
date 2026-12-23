import localFont from "next/font/local";

/**
 * Tipografías de la marca (archivos OFL en `src/app/fonts/`).
 * Lenguaje visual «Atención que se siente» (port del diseño de Lovable):
 * DM Sans para el cuerpo y la interfaz, Cormorant Garamond para el
 * editorial (titulares y marca) y Geist Mono para cifras y códigos.
 * Se cargan con `next/font/local` para un build determinista, sin red.
 */

/** Sans — cuerpo, interfaz y microcopy (DM Sans, SIL OFL, variable). */
export const bodyFace = localFont({
  src: "./fonts/DMSans-Variable.ttf",
  weight: "100 1000",
  variable: "--font-body-face",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
  adjustFontFallback: false,
});

/** Editorial — titulares, palabra de marca y citas (Cormorant Garamond, SIL OFL). */
export const editorialFace = localFont({
  src: [
    {
      path: "./fonts/CormorantGaramond-Variable.ttf",
      weight: "300 700",
      style: "normal",
    },
    {
      path: "./fonts/CormorantGaramond-Italic-Variable.ttf",
      weight: "300 700",
      style: "italic",
    },
  ],
  variable: "--font-editorial-face",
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
