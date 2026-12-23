import type {
  Appointment,
  AttendanceStatus,
  AvailabilitySlot,
  ChatQuickReply,
} from "@/shared/types";
import { isDemoMode } from "@/demo/mode";

/**
 * Cliente HTTP de la API (API Gateway).
 * - Rutas públicas: servicios, disponibilidad y chat.
 * - Rutas del panel: requieren el JWT de Cognito (Authorization header).
 * El navegador nunca accede directamente a DynamoDB.
 * En modo demo (NEXT_PUBLIC_DEMO_MODE=true) apunta a las rutas /api/**
 * del propio Next.js, que replican el mismo contrato con un store en memoria.
 */

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function apiUrl(path: string): string {
  if (isDemoMode()) return `/api${path}`;
  if (!API_BASE) {
    throw new ApiError(
      0,
      "config_missing",
      "Falta NEXT_PUBLIC_API_BASE_URL. Copia .env.example a .env.local y configúralo (o activa el modo demo con NEXT_PUBLIC_DEMO_MODE=true).",
    );
  }
  return `${API_BASE}${path}`;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  idToken?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (idToken) headers.authorization = `Bearer ${idToken}`;

  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...options, headers });
  } catch {
    throw new ApiError(0, "network_error", "No se pudo contactar con la API.");
  }

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      (data.error as string) ?? "error",
      (data.message as string) ?? "Error inesperado.",
    );
  }
  return data as T;
}

// ------------------------------------------------------------- públicas

export interface ServicesResponse {
  salon: {
    name: string;
    address: string;
    phone: string;
    timezone: string;
    marginMinutes: number;
    cancelLeadHours: number;
    fictitiousConfig: boolean;
  };
  services: Array<{
    id: string;
    name: string;
    durationMinutes: number;
    kind: "base" | "addon";
  }>;
}

export function fetchServices(): Promise<ServicesResponse> {
  return request<ServicesResponse>("/services");
}

export interface AvailabilityResponse {
  date: string;
  serviceId: string;
  durationMinutes: number;
  slots: AvailabilitySlot[];
}

export function fetchAvailability(params: {
  date: string;
  serviceId: string;
  addonIds?: string[];
}): Promise<AvailabilityResponse> {
  const query = new URLSearchParams({
    date: params.date,
    serviceId: params.serviceId,
  });
  if (params.addonIds?.length) query.set("addonIds", params.addonIds.join(","));
  return request<AvailabilityResponse>(`/availability?${query.toString()}`);
}

export function sendChatMessage(payload: {
  conversationId: string;
  message: string;
}): Promise<{
  conversationId: string;
  reply: string;
  mode?: "ai" | "basic";
  /** Opciones rápidas (botones) del último turno; aditivo y opcional. */
  quickReplies?: ChatQuickReply[];
}> {
  return request("/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// -------------------------------------------------------------- panel

export interface ListAppointmentsResponse {
  from: string;
  to: string;
  appointments: Appointment[];
}

export function listAppointments(
  idToken: string,
  from: string,
  to: string,
): Promise<ListAppointmentsResponse> {
  return request(`/appointments?from=${from}&to=${to}`, {}, idToken);
}

export interface CreateAppointmentPayload {
  customerName: string;
  customerPhone: string;
  serviceId: string;
  addonIds: string[];
  startAt: string;
  idempotencyKey: string;
  source: "manual";
}

export function createAppointment(
  idToken: string,
  payload: CreateAppointmentPayload,
): Promise<{ appointment: Appointment }> {
  return request(
    "/appointments",
    { method: "POST", body: JSON.stringify(payload) },
    idToken,
  );
}

export function updateAppointment(
  idToken: string,
  appointmentId: string,
  patch: Partial<{
    serviceId: string;
    addonIds: string[];
    startAt: string;
    customerName: string;
    customerPhone: string;
  }>,
  idempotencyKey: string,
): Promise<{ appointment: Appointment }> {
  return request(
    `/appointments/${appointmentId}`,
    { method: "PATCH", body: JSON.stringify({ ...patch, idempotencyKey }) },
    idToken,
  );
}

export function cancelAppointment(
  idToken: string,
  appointmentId: string,
): Promise<{ appointment: Appointment }> {
  return request(
    `/appointments/${appointmentId}`,
    { method: "DELETE" },
    idToken,
  );
}

export function setAttendance(
  idToken: string,
  appointmentId: string,
  attendance: AttendanceStatus,
): Promise<{ appointment: Appointment }> {
  return request(
    `/appointments/${appointmentId}/attendance`,
    { method: "PUT", body: JSON.stringify({ attendance }) },
    idToken,
  );
}
