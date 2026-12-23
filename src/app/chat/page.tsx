import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { ArrowLeft } from "@/components/icons";
import { CANCEL_MIN_LEAD_HOURS } from "@/shared/config/salon";

export const metadata: Metadata = {
  title: "Chat de reservas · Destellos Nails",
  description:
    "Consulta servicios y horarios, y reserva, cambia o cancela tu cita con Naila, la asistente de Destellos Nails. Disponible 24/7.",
};

/**
 * Página de chat: conversación en español con la asistente de reservas
 * (Amazon Bedrock) para consultar servicios, disponibilidad y gestionar
 * citas 24/7. Las reservas quedan confirmadas solo cuando se guardan.
 */
export default function ChatPage() {
  return (
    <main id="contenido" className="flex-1">
      <header className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 px-5 pt-7 pb-4">
        <Link href="/" aria-label="Destellos Nails — inicio">
          <Wordmark small />
        </Link>
        <Link href="/" className="back-link">
          <ArrowLeft size={16} /> Volver al estudio
        </Link>
      </header>

      <section
        aria-labelledby="chat-titulo"
        className="mx-auto w-full max-w-2xl px-5 pb-10"
      >
        <div className="mb-5">
          <span className="eyebrow">
            <span className="short-line" aria-hidden="true" /> Reservas 24/7
          </span>
          <h1 id="chat-titulo" className="mt-3 text-4xl sm:text-5xl">
            Tu cita, en un momento.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
            Pregúntale a Naila por servicios y horarios, o reserva directamente.
            Te confirmamos la cita solo cuando queda guardada.
          </p>
        </div>

        <ChatWindow />

        <p className="policy-note">
          Cambios y cancelaciones con {CANCEL_MIN_LEAD_HOURS} horas de
          antelación. Fuera de ese plazo, requieren revisión de la dueña.
        </p>
      </section>
    </main>
  );
}
