import type { Metadata, Viewport } from "next";
import "./globals.css";
import { bodyFace, editorialFace, monoFace } from "./typography";
import { SALON_NAME } from "@/shared/config/salon";

export const metadata: Metadata = {
  title: `${SALON_NAME} · Tu momento de belleza`,
  description:
    "Atención que se siente. Detalles que se notan. Descubre el estudio de manicura Destellos Nails y reserva tu momento con nuestro asistente, disponible 24/7.",
};

export const viewport: Viewport = {
  themeColor: "#faf8f4",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${bodyFace.variable} ${editorialFace.variable} ${monoFace.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-on-dark"
        >
          Saltar al contenido
        </a>
        {children}
      </body>
    </html>
  );
}
