"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkle } from "@/components/brand/Sparkle";
import { STARTER_QUICK_REPLIES } from "@/domain/chat-options";
import type { ChatMessage, ChatQuickReply } from "@/shared/types";
import { sendChatMessage } from "@/lib/api";

/** Mensaje local: el contenido que se pinta + las opciones del turno. */
interface LocalMessage extends ChatMessage {
  quickReplies?: ChatQuickReply[];
}

const GREETING: LocalMessage = {
  role: "assistant",
  content:
    "¡Hola! Soy Naila, la asistente de Destellos Nails 🌸 Puedo resolver dudas sobre servicios y horarios, y ayudarte a reservar, cambiar o cancelar tu cita. ¿En qué te ayudo?",
  quickReplies: STARTER_QUICK_REPLIES,
};

/**
 * Nueva conversación: UUID criptográfico cuando existe (siempre en
 * navegadores modernos); contador estático como último recurso.
 */
let conversationCounter = 0;
function newConversationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  conversationCounter += 1;
  // Reserva determinista (≥8 caracteres, como exige el esquema del chat).
  return `conv-${String(conversationCounter).padStart(8, "0")}`;
}

/**
 * Ventana de conversación con la asistente (POST /chat).
 * El historial lo guarda el servidor: aquí solo se muestra y se envía el
 * mensaje nuevo (`{ conversationId, message }`).
 *
 * Las opciones rápidas (botones) del último turno se pintan sobre el
 * compositor: al pulsarlas se envía su `message` y se muestra su `label`.
 */
export function ChatWindow() {
  const [messages, setMessages] = useState<LocalMessage[]>([GREETING]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // Modo básico: el asistente por reglas responde sin IA (Bedrock no disponible).
  const [basicMode, setBasicMode] = useState(false);
  // Se genera en el primer envío (evento), nunca durante el render.
  const conversationIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bottomRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  }, [messages, busy]);

  async function send(rawText: string, displayText?: string) {
    const text = rawText.trim();
    if (!text || busy) return;

    if (!conversationIdRef.current) {
      conversationIdRef.current = newConversationId();
    }

    // La burbuja del usuario muestra lo que eligió; al servidor va el mensaje.
    const shown = displayText ?? text;
    const next: LocalMessage[] = [...messages, { role: "user", content: shown }];
    setMessages(next);
    setInput("");
    setBusy(true);

    try {
      const data = await sendChatMessage({
        conversationId: conversationIdRef.current,
        message: text,
      });
      setBasicMode(data.mode === "basic");
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: data.reply,
          quickReplies: data.quickReplies,
        },
      ]);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "No se pudo enviar el mensaje. Inténtalo de nuevo.";
      setMessages((current) => [
        ...current,
        { role: "assistant", content: `⚠️ ${message}` },
      ]);
    } finally {
      setBusy(false);
    }
  }

  // Opciones del último turno del asistente: solo tiene sentido mostrar las
  // más recientes, y nunca mientras se está escribiendo la respuesta.
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const quickReplies = busy ? [] : (lastAssistant?.quickReplies ?? []);

  return (
    <div className="chat-window">
      <div className="chat-heading">
        <span className="chat-avatar">
          <Sparkle size={23} />
        </span>
        <div>
          <h2>Naila, tu asistente</h2>
          <p>Un momento para ti, sin complicaciones.</p>
        </div>
      </div>

      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Conversación con la asistente"
        className="chat-scroll"
      >
        {messages.map((message, index) => {
          const isError = message.content.startsWith("⚠️");
          return (
            <div
              key={index}
              className={`bubble ${message.role === "user" ? "user" : isError ? "error" : "assistant"}`}
            >
              {message.content}
            </div>
          );
        })}
        {busy && (
          <div className="bubble assistant typing">Naila está escribiendo…</div>
        )}
        <div ref={bottomRef} />
      </div>

      {basicMode && (
        <p role="note" className="notice notice-warning mx-5 mb-3">
          Asistente en modo básico de reserva (sin IA, mientras se restablece el
          servicio). Tus reservas se guardan igual.
        </p>
      )}

      {quickReplies.length > 0 && (
        <div className="chat-chips" role="group" aria-label="Opciones sugeridas">
          {quickReplies.map((option) => (
            <button
              key={`${option.label}-${option.message}`}
              type="button"
              disabled={busy}
              onClick={() => void send(option.message, option.label)}
              className="chip"
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      <form
        className="chat-input"
        onSubmit={(event) => {
          event.preventDefault();
          void send(input);
        }}
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Escribe tu mensaje…"
          aria-label="Mensaje"
          name="mensaje"
          type="text"
          autoComplete="off"
        />
        <button type="submit" disabled={busy || input.trim().length === 0}>
          {busy ? "Enviando…" : "Enviar"}
        </button>
      </form>

      <p className="chat-foot">
        Con cariño, Destellos · Reservas con Naila. Cambios y cancelaciones con
        al menos 12 horas de antelación.
      </p>
    </div>
  );
}
