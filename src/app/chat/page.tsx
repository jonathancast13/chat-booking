import Link from "next/link";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { CANCEL_MIN_LEAD_HOURS } from "@/shared/config/salon";

/**
 * Página de chat: conversación en español con el asistente (Amazon Bedrock)
 * para consultar servicios, disponibilidad y solicitar citas 24/7.
 */
export default function ChatPage() {
  return (
    <main
      id="contenido"
      className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 py-6"
    >
      <header className="mb-5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2 border-b border-gold/20 pb-4">
        <div>
          <h1 className="font-display text-[1.6rem] leading-tight text-paper sm:text-3xl">
            Chat de reservas
          </h1>
          <p className="font-serif text-sm italic text-gold-light">
            Disponible 24/7
          </p>
        </div>
        <Link
          href="/"
          className="touch-manipulation text-sm text-paper/60 transition-colors hover:text-paper"
        >
          ← Volver al inicio
        </Link>
      </header>

      <ChatWindow />

      <p className="mt-4 text-center text-xs text-paper/50">
        Confirmamos la cita solo cuando queda guardada. Cambios y cancelaciones:
        con al menos {CANCEL_MIN_LEAD_HOURS} horas de antelación.
      </p>
    </main>
  );
}
