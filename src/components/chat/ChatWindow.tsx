"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/shared/types";
import { sendChatMessage } from "@/lib/api";

const GREETING: ChatMessage = {
  role: "assistant",
  content:
    "¡Hola! Soy el asistente de Destellos Nails 🌸 Puedo resolver dudas sobre servicios y horarios, y ayudarte a reservar, cambiar o cancelar tu cita. ¿En qué te ayudo?",
};

/**
 * Ventana de conversación con el asistente (POST /chat).
 * El historial lo guarda el servidor: aquí solo se muestra y se envía el
 * mensaje nuevo (`{ conversationId, message }`).
 */
export function ChatWindow() {
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // Se genera en el primer envío (evento), nunca durante el render.
  const conversationIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;

    if (!conversationIdRef.current) {
      conversationIdRef.current =
        typeof crypto !== "undefined"
          ? crypto.randomUUID()
          : `conv-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    const next: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setBusy(true);

    try {
      const data = await sendChatMessage({
        conversationId: conversationIdRef.current,
        message: text,
      });
      setMessages((current) => [...current, { role: "assistant", content: data.reply }]);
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

  return (
    <div className="flex h-[70vh] flex-col rounded-xl border border-neutral-200 bg-white shadow-sm">
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((message, index) => (
          <div
            key={index}
            className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <p
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${
                message.role === "user"
                  ? "bg-neutral-900 text-white"
                  : "bg-neutral-100 text-neutral-800"
              }`}
            >
              {message.content}
            </p>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <p className="rounded-2xl bg-neutral-100 px-4 py-2 text-sm text-neutral-500">
              Escribiendo…
            </p>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        className="flex gap-2 border-t border-neutral-200 p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Escribe tu mensaje…"
          aria-label="Mensaje"
          className="flex-1 rounded-full border border-neutral-300 px-4 py-2 text-sm focus:border-neutral-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || input.trim().length === 0}
          className="rounded-full bg-neutral-900 px-5 py-2 text-sm text-white disabled:opacity-40"
        >
          Enviar
        </button>
      </form>
    </div>
  );
}
