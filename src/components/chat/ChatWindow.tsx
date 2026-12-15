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
      setBasicMode(data.mode === "basic");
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
    <div className="flex h-[70vh] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-gold/25 bg-ink-raise">
      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Conversación con el asistente"
        className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
      >
        {messages.map((message, index) => {
          const isError = message.content.startsWith("⚠️");
          return (
            <div
              key={index}
              className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <p
                className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  message.role === "user"
                    ? "rounded-br-sm bg-gold text-ink"
                    : isError
                      ? "rounded-bl-sm border border-red-400/40 bg-red-500/10 text-red-100"
                      : "rounded-bl-sm border border-white/10 bg-white/10 text-paper/90"
                }`}
              >
                {message.content}
              </p>
            </div>
          );
        })}
        {busy && (
          <div className="flex justify-start">
            <p className="rounded-2xl rounded-bl-sm border border-white/10 bg-white/10 px-4 py-2.5 text-sm text-paper/60">
              Escribiendo…
            </p>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {basicMode && (
        <p
          role="note"
          className="border-t border-gold/10 bg-ink-raise/90 px-4 py-1 text-center font-mono text-[0.62rem] tracking-wide text-paper/40"
        >
          Asistente en modo básico de reserva (sin IA, mientras se restablece el servicio).
        </p>
      )}

      <form
        className="flex gap-2 border-t border-gold/20 p-3"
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
          name="mensaje"
          type="text"
          autoComplete="off"
          className="min-h-[44px] min-w-0 flex-1 touch-manipulation rounded-full border border-gold/30 bg-ink px-4 py-2.5 text-sm text-paper placeholder:text-paper/40"
        />
        <button
          type="submit"
          disabled={busy || input.trim().length === 0}
          className="min-h-[44px] touch-manipulation rounded-full bg-gold px-6 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-gold-light disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Enviando…" : "Enviar"}
        </button>
      </form>
    </div>
  );
}
