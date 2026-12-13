import Link from "next/link";
import { ChatWindow } from "@/components/chat/ChatWindow";

/**
 * Página de chat: conversación en español con el asistente (Amazon Bedrock)
 * para consultar servicios, disponibilidad y solicitar citas 24/7.
 */
export default function ChatPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col px-4 py-6">
      <header className="mb-4 flex items-center justify-between">
        <Link href="/" className="text-sm text-neutral-500 hover:text-neutral-900">
          ← Volver al inicio
        </Link>
        <span className="text-sm font-medium">Chat de reservas · 24/7</span>
      </header>

      <ChatWindow />

      <p className="mt-3 text-center text-xs text-neutral-400">
        Confirmamos la cita solo cuando queda guardada. Cambios y cancelaciones:
        con al menos 12 horas de antelación.
      </p>
    </main>
  );
}
