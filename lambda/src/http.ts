/**
 * Tipos HTTP mínimos para eventos de API Gateway (HTTP API, payload v2)
 * y helpers de respuesta. Sin dependencias externas.
 */

export interface HttpEventV2 {
  rawPath: string;
  routeKey?: string;
  queryStringParameters?: Record<string, string | undefined> | null;
  pathParameters?: Record<string, string | undefined> | null;
  headers?: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
  requestContext: {
    http: {
      method: string;
      path: string;
      sourceIp?: string;
    };
    authorizer?: {
      jwt?: {
        claims?: Record<string, string>;
      };
    };
  };
}

export interface HttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export function json(statusCode: number, payload: unknown): HttpResult {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  };
}

/** Cuerpo JSON de la petición; lanza error 400 si no es JSON válido. */
export function parseBody<T>(event: HttpEventV2): T {
  if (!event.body) {
    throw new HttpError(400, "bad_request", "Falta el cuerpo de la petición.");
  }
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError(400, "bad_request", "El cuerpo no es JSON válido.");
  }
}

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
