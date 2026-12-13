import { chatRequestSchema } from "@/shared/schemas";
import { runDemoChat } from "@/demo/chat";
import { demoGuard, isResponse, json, parseBody, validationError } from "@/demo/http";

/**
 * POST /api/chat — asistente demo de reglas (espejo de la ruta real).
 * Mismo contrato que la API real: { conversationId, messages } →
 * { conversationId, reply }. En modo demo NO se usa Bedrock.
 */
export async function POST(request: Request): Promise<Response> {
  const guard = demoGuard();
  if (guard) return guard;

  const body = await parseBody<unknown>(request);
  if (isResponse(body)) return body;

  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);

  const { conversationId, messages } = parsed.data;
  const reply = runDemoChat(conversationId, messages);

  return json(200, { conversationId, reply });
}
