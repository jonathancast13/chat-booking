import { chatRequestSchema } from "@/shared/schemas";
import type { ChatMessage, ChatQuickReply } from "@/shared/types";
import { runConversation } from "./chat/converse";
import { logFallback, runFallbackChat } from "./chat/fallback";
import { validationError } from "./handlers/common";
import { json, parseBody, type HttpEventV2, type HttpResult } from "./http";
import { logError, logInfo, metric } from "./logger";
import { loadChatHistory, saveChatHistory } from "./repository/db";

/**
 * POST /chat — asistente de reservas (Bedrock Converse API + herramientas).
 *
 * El historial vive en el servidor (ítem CHAT#<conversationId>, máx. 30
 * mensajes, TTL 30 días): el cliente solo envía el mensaje nuevo.
 *
 * - Nunca se registra el contenido de los mensajes (pueden contener nombre y
 *   teléfono): solo conversationId, herramientas y códigos de resultado.
 * - Si el historial no se puede leer ni escribir ANTES de conversar, se
 *   responde 503 sin ejecutar nada (ninguna herramienta corre, por tanto
 *   ninguna cita puede quedar confirmada).
 * - Si Bedrock no está disponible, cae al asistente por reglas (modo básico,
 *   mismo backend validado). Si tampoco puede, 503 sin reservar nada.
 * - La respuesta lleva `quickReplies` (opcional): botones de la interfaz
 *   derivados de forma determinista del flujo o de las herramientas.
 */

/** Errores de servicio de Bedrock que justifican el modo básico. */
function isBedrockUnavailable(error: unknown): boolean {
  const name = (error as { name?: string })?.name ?? "";
  return [
    "ThrottlingException",
    "AccessDeniedException",
    "ServiceUnavailableException",
    "ServiceUnavailable",
    "ModelNotReadyException",
    "InternalServerException",
    "ExpiredTokenException",
  ].includes(name);
}

function storageUnavailable(): HttpResult {
  return json(503, {
    error: "storage_error",
    message:
      "No se pudo acceder al historial de la conversación: NADA se ha guardado. Inténtalo de nuevo en unos segundos.",
    confirmed: false,
  });
}

export async function handler(event: HttpEventV2): Promise<HttpResult> {
  try {
    const parsed = chatRequestSchema.safeParse(parseBody(event));
    if (!parsed.success) {
      metric("ChatRequests", 1, { operation: "chat", result: "validation_error" });
      return validationError(parsed.error);
    }

    const { conversationId, message } = parsed.data;

    // 1) Leer historial: sin lectura fiable no se continúa.
    let history: ChatMessage[];
    try {
      history = await loadChatHistory(conversationId);
    } catch {
      metric("ChatRequests", 1, { operation: "chat", result: "history_read_error" });
      return storageUnavailable();
    }

    const userMessage: ChatMessage = { role: "user", content: message };
    const messages: ChatMessage[] = [...history, userMessage];

    // 2) Persistir el mensaje del usuario ANTES de conversar: cualquier fallo
    //    aquí ocurre antes de ejecutar herramientas, así que no puede haber
    //    ninguna cita creada ni confirmada.
    try {
      await saveChatHistory(conversationId, messages);
    } catch {
      metric("ChatRequests", 1, { operation: "chat", result: "history_write_error" });
      return storageUnavailable();
    }

    // 3) Conversación con Bedrock (herramientas validadas por el backend).
    let reply: string;
    let quickReplies: ChatQuickReply[] = [];
    let mode: "ai" | "basic" = "ai";
    try {
      const conversation = await runConversation(conversationId, messages);
      reply = conversation.reply;
      quickReplies = conversation.quickReplies;
    } catch (error) {
      if (!isBedrockUnavailable(error)) throw error;
      // Modo básico: mismo backend validado, solo reglas (sin IA).
      logError("chat_modo_basico_activado", {
        conversationId,
        errorName: (error as { name?: string })?.name ?? "unknown",
      });
      logFallback(conversationId);
      const fallback = await runFallbackChat(conversationId, messages);
      reply = fallback.reply;
      quickReplies = fallback.quickReplies ?? [];
      mode = "basic";
    }

    // 4) Guardar la respuesta del asistente. Si esto falla, la respuesta
    //    sigue siendo válida (las herramientas ya persistieron en DynamoDB):
    //    se registra el fallo pero se responde 200 con la respuesta real.
    try {
      await saveChatHistory(conversationId, [
        ...messages,
        { role: "assistant", content: reply },
      ]);
    } catch {
      metric("ChatRequests", 1, { operation: "chat", result: "history_reply_error" });
      logError("historial_respuesta_no_guardado", { conversationId });
    }

    metric("ChatRequests", 1, { operation: "chat", result: "ok" });
    // Sin contenido del mensaje: minimización de datos personales.
    logInfo("chat_completado", { conversationId, mensajes: messages.length, mode });

    // `quickReplies` es opcional y aditivo: solo cuando hay botones que pintar.
    return json(200, {
      conversationId,
      reply,
      mode,
      ...(quickReplies.length > 0 ? { quickReplies } : {}),
    });
  } catch (error) {
    if (error instanceof Error && "statusCode" in error) {
      const httpError = error as Error & { statusCode: number; code: string };
      return json(httpError.statusCode, {
        error: httpError.code,
        message: httpError.message,
      });
    }

    metric("ChatRequests", 1, { operation: "chat", result: "unavailable" });
    logError("chat_no_disponible", {
      errorName: (error as { name?: string })?.name ?? "unknown",
    });
    return json(503, {
      error: "chat_unavailable",
      message:
        "El asistente no está disponible ahora mismo y no se ha reservado nada. Prueba en unos minutos o llámanos al salón.",
      confirmed: false,
    });
  }
}
