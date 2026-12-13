import { chatRequestSchema } from "@/shared/schemas";
import { runConversation } from "./chat/converse";
import { validationError } from "./handlers/common";
import { json, parseBody, type HttpEventV2, type HttpResult } from "./http";
import { logError, logInfo, metric } from "./logger";

/**
 * POST /chat — asistente de reservas (Bedrock Converse API + herramientas).
 *
 * - Nunca se registra el contenido de los mensajes (pueden contener nombre y
 *   teléfono): solo conversationId, herramientas y códigos de resultado.
 * - Si Bedrock o las herramientas fallan, se responde 503 indicando que nada
 *   quedó confirmado.
 */
export async function handler(event: HttpEventV2): Promise<HttpResult> {
  try {
    const parsed = chatRequestSchema.safeParse(parseBody(event));
    if (!parsed.success) {
      metric("ChatRequests", 1, { operation: "chat", result: "validation_error" });
      return validationError(parsed.error);
    }

    const { conversationId, messages } = parsed.data;
    const reply = await runConversation(conversationId, messages);

    metric("ChatRequests", 1, { operation: "chat", result: "ok" });
    // Sin contenido del mensaje: minimización de datos personales.
    logInfo("chat_completado", { conversationId, mensajes: messages.length });

    return json(200, { conversationId, reply });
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
        "El asistente no está disponible ahora mismo y no se ha guardado nada. Prueba en unos minutos o llámanos al salón.",
      confirmed: false,
    });
  }
}
