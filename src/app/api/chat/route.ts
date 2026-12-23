import { chatRequestSchema } from "@/shared/schemas";
import { appendDemoHistory, runDemoChat } from "@/demo/chat";
import { demoGuard, isResponse, json, parseBody, validationError } from "@/demo/http";

/**
 * POST /api/chat — asistente demo de reglas (espejo de la ruta real).
 * Mismo contrato que la API real: { conversationId, message } →
 * { conversationId, reply }. El historial lo mantiene el servidor (en
 * memoria, al igual que el resto del store demo). En modo demo NO se usa
 * Bedrock.
 */
export async function POST(request: Request): Promise<Response> {
  const guard = demoGuard();
  if (guard) return guard;

  const body = await parseBody<unknown>(request);
  if (isResponse(body)) return body;

  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);

  const { conversationId, message } = parsed.data;

  // Historial servidor-side (en memoria): paridad con el contrato real.
  appendDemoHistory(conversationId, { role: "user", content: message });
  const result = runDemoChat(conversationId, [
    { role: "user", content: message },
  ]);
  appendDemoHistory(conversationId, { role: "assistant", content: result.reply });

  // `quickReplies` opcional y aditivo: botones de la interfaz, como en la
  // API real. Sin IA ni Bedrock en demo.
  return json(200, {
    conversationId,
    reply: result.reply,
    ...(result.quickReplies?.length ? { quickReplies: result.quickReplies } : {}),
  });
}
