import type {
  ApiErrorEnvelope,
  AuditLogCreate,
  AuditLogRecord,
  BaselineRouteRequest,
  BaselineRouteResponse,
  ExtractedIntelResponse,
  GraphDefinitionResponse,
  HealthResponse,
  IntelReportRequest,
  KeyStatusResponse,
  RouteRequest,
  RouteResponse,
  SaveKeyRequest,
} from "./types";

export const API_BASE_URL = "http://127.0.0.1:8000";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly errorCode: string;
  public readonly retriesAttempted: number;
  public readonly manualFallbackAvailable: boolean;
  public readonly envelope: ApiErrorEnvelope;

  constructor(status: number, envelope: ApiErrorEnvelope) {
    super(envelope.message);
    this.name = "ApiClientError";
    this.status = status;
    this.errorCode = envelope.error_code;
    this.retriesAttempted = envelope.retries_attempted;
    this.manualFallbackAvailable = envelope.manual_fallback_available;
    this.envelope = envelope;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeErrorEnvelope(status: number, payload: unknown): ApiErrorEnvelope {
  if (isRecord(payload)) {
    const errorCode =
      typeof payload.error_code === "string" && payload.error_code.trim()
        ? payload.error_code
        : `HTTP_${status}`;

    let message = `Request failed with HTTP ${status}.`;
    if (typeof payload.message === "string" && payload.message.trim()) {
      message = payload.message;
    } else if (typeof payload.detail === "string" && payload.detail.trim()) {
      message = payload.detail;
    } else if (Array.isArray(payload.detail) && payload.detail.length > 0) {
      const first = payload.detail[0];
      if (isRecord(first) && typeof first.msg === "string") {
        message = first.msg;
      }
    }

    const retriesAttempted =
      typeof payload.retries_attempted === "number" &&
      Number.isFinite(payload.retries_attempted)
        ? payload.retries_attempted
        : 0;

    const manualFallbackAvailable =
      typeof payload.manual_fallback_available === "boolean"
        ? payload.manual_fallback_available
        : false;

    return {
      error_code: errorCode,
      message,
      retries_attempted: retriesAttempted,
      manual_fallback_available: manualFallbackAvailable,
    };
  }

  return {
    error_code: `HTTP_${status}`,
    message: `Request failed with HTTP ${status}.`,
    retries_attempted: 0,
    manual_fallback_available: false,
  };
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Network connection failed";
    throw new ApiClientError(0, {
      error_code: "NETWORK_ERROR",
      message: `Unable to reach RED Route API (${API_BASE_URL}): ${reason}`,
      retries_attempted: 0,
      manual_fallback_available: false,
    });
  }

  let parsedBody: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }
  } else {
    const text = await response.text().catch(() => "");
    if (text.trim()) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = { message: text.trim() };
      }
    }
  }

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      normalizeErrorEnvelope(response.status, parsedBody),
    );
  }

  return parsedBody as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health", { method: "GET" });
}

export function getGraph(): Promise<GraphDefinitionResponse> {
  return requestJson<GraphDefinitionResponse>("/api/graph", { method: "GET" });
}

export function extractIntel(
  payload: IntelReportRequest,
): Promise<ExtractedIntelResponse> {
  return requestJson<ExtractedIntelResponse>("/api/extract", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function computeRoute(payload: RouteRequest): Promise<RouteResponse> {
  return requestJson<RouteResponse>("/api/route", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function computeBaselineRoute(
  payload: BaselineRouteRequest,
): Promise<BaselineRouteResponse> {
  return requestJson<BaselineRouteResponse>("/api/route/baseline", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getLogs(limit = 50): Promise<AuditLogRecord[]> {
  const boundedLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  return requestJson<AuditLogRecord[]>(`/api/logs?limit=${boundedLimit}`, {
    method: "GET",
  });
}

export function createLog(payload: AuditLogCreate): Promise<AuditLogRecord> {
  return requestJson<AuditLogRecord>("/api/logs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getKeyStatus(): Promise<KeyStatusResponse> {
  return requestJson<KeyStatusResponse>("/api/settings/key-status", {
    method: "GET",
  });
}

export function saveKey(payload: SaveKeyRequest): Promise<KeyStatusResponse> {
  return requestJson<KeyStatusResponse>("/api/settings/key", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteKey(): Promise<KeyStatusResponse> {
  return requestJson<KeyStatusResponse>("/api/settings/key", {
    method: "DELETE",
  });
}
