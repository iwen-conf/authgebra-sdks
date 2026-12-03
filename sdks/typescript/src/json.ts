import {
  AuthgebraApiError,
  AuthgebraProtocolError,
} from "./errors.js";
import type { CommitState, Meta, Page, Violation } from "./models.gen.js";
import {
  extractTraceIdFromTraceparent,
  isValidRequestId,
  isValidTraceId,
} from "./trace.js";
import type { EnvelopeKind, MetaRaw } from "./types.js";

const C2_CHECKSUM_RE = /^c2:[0-9a-f]{64}$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidC2Checksum(value: string): boolean {
  return C2_CHECKSUM_RE.test(value);
}

export function sanitizeBodySnippet(rawText: string): string {
  let out = "";
  const limit = Math.min(rawText.length, 256);
  for (let i = 0; i < limit; i += 1) {
    const code = rawText.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      out += rawText.charAt(i);
    } else if (code === 0x0a || code === 0x0d || code === 0x09) {
      out += " ";
    }
  }
  return out;
}

export async function readBoundedText(
  response: Response,
  maxBytes: number,
  requestId?: string,
  traceId?: string,
): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (contentLength !== null && /^\d+$/.test(contentLength.trim())) {
    const declared = Number(contentLength.trim());
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel();
      throw new AuthgebraProtocolError({
        kind: "response_too_large",
        status: response.status,
        message: `response Content-Length ${declared} exceeds limit ${maxBytes}`,
        requestId,
        traceId,
      });
    }
  }

  if (response.body === null) {
    const text = await response.text();
    const byteLen = new TextEncoder().encode(text).byteLength;
    if (byteLen > maxBytes) {
      throw new AuthgebraProtocolError({
        kind: "response_too_large",
        status: response.status,
        message: `response size ${byteLen} exceeds limit ${maxBytes}`,
        requestId,
        traceId,
      });
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) {
        break;
      }
      const chunk = step.value;
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new AuthgebraProtocolError({
          kind: "response_too_large",
          status: response.status,
          message: `response exceeded limit of ${maxBytes} bytes`,
          requestId,
          traceId,
        });
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(combined);
}

/**
 * Extracts exact base-10 integer literals from the top-level `"meta"` object in
 * raw JSON text so 64-bit integers beyond `Number.MAX_SAFE_INTEGER` never lose
 * precision to IEEE-754 float conversion.
 */
export function extractRawMetaInts(rawText: string): MetaRaw | undefined {
  const metaMatch = /"meta"\s*:\s*\{/.exec(rawText);
  if (metaMatch === null) {
    return undefined;
  }
  const openBrace = metaMatch.index + metaMatch[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let closeBrace = -1;
  for (let i = openBrace; i < rawText.length; i += 1) {
    const ch = rawText.charAt(i);
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        closeBrace = i;
        break;
      }
    }
  }
  if (closeBrace === -1) {
    return undefined;
  }
  const slice = rawText.slice(openBrace, closeBrace + 1);
  const revMatch = /"authz_revision"\s*:\s*(-?\d+)/.exec(slice);
  if (revMatch === null || revMatch[1] === undefined) {
    return undefined;
  }
  const genMatch = /"snapshot_generation"\s*:\s*(-?\d+)/.exec(slice);
  if (genMatch !== null && genMatch[1] !== undefined) {
    return {
      authz_revision: revMatch[1],
      snapshot_generation: genMatch[1],
    };
  }
  return {
    authz_revision: revMatch[1],
  };
}

export function resolveHeaderRequestId(headers: Headers): {
  readonly requestId?: string;
  readonly valid: boolean;
} {
  const raw = headers.get("x-request-id");
  if (raw === null) {
    return { valid: false };
  }
  const trimmed = raw.trim();
  if (!isValidRequestId(trimmed)) {
    return { valid: false };
  }
  return { requestId: trimmed, valid: true };
}

export function resolveHeaderTraceId(headers: Headers): string | undefined {
  const rawTraceId = headers.get("x-trace-id");
  if (rawTraceId !== null) {
    const trimmed = rawTraceId.trim();
    if (isValidTraceId(trimmed)) {
      return trimmed;
    }
  }
  const rawTraceparent = headers.get("traceparent");
  if (rawTraceparent !== null) {
    return extractTraceIdFromTraceparent(rawTraceparent.trim());
  }
  return undefined;
}

function parseRetryAfterHeader(headers: Headers): number | undefined {
  const raw = headers.get("retry-after");
  if (raw === null) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isSafeInteger(seconds) && seconds >= 0) {
      return seconds;
    }
  }
  return undefined;
}

function parseCommitState(value: unknown): CommitState | undefined {
  if (value === "committed_unpublished") {
    return "committed_unpublished";
  }
  return undefined;
}

function parseViolations(details: unknown): readonly Violation[] {
  if (!isRecord(details)) {
    return [];
  }
  const raw = details["violations"];
  if (!Array.isArray(raw)) {
    return [];
  }
  const violations: Violation[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      continue;
    }
    const reason = item["reason"];
    const message = item["message"];
    const path = item["path"];
    if (typeof reason === "string" && typeof message === "string") {
      violations.push({
        reason,
        message,
        path: typeof path === "string" ? path : null,
      });
    }
  }
  return violations;
}

export function parseApiErrorResponse(
  status: number,
  headers: Headers,
  rawText: string,
): AuthgebraApiError {
  const headerReq = resolveHeaderRequestId(headers);
  const headerTraceId = resolveHeaderTraceId(headers);

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (cause) {
    throw new AuthgebraProtocolError({
      kind: "non_json_response",
      status,
      requestId: headerReq.requestId,
      traceId: headerTraceId,
      bodySnippet: sanitizeBodySnippet(rawText),
      cause,
    });
  }

  if (!isRecord(parsed) || !isRecord(parsed["error"])) {
    throw new AuthgebraProtocolError({
      kind: "malformed_error_body",
      status,
      message: "expected JSON object with 'error' field",
      requestId: headerReq.requestId,
      traceId: headerTraceId,
      bodySnippet: sanitizeBodySnippet(rawText),
    });
  }

  const errObj = parsed["error"];
  const code = errObj["code"];
  const message = errObj["message"];
  if (typeof code !== "string" || code.length === 0 || typeof message !== "string") {
    throw new AuthgebraProtocolError({
      kind: "malformed_error_body",
      status,
      message: "error object requires non-empty string 'code' and string 'message'",
      requestId: headerReq.requestId,
      traceId: headerTraceId,
      bodySnippet: sanitizeBodySnippet(rawText),
    });
  }

  const rawBodyRequestId = errObj["request_id"];
  const bodyRequestId =
    typeof rawBodyRequestId === "string" && rawBodyRequestId.length > 0
      ? rawBodyRequestId
      : undefined;

  let effectiveRequestId: string | undefined;
  let requestIdMismatch = false;
  if (headerReq.valid && headerReq.requestId !== undefined) {
    effectiveRequestId = headerReq.requestId;
    if (
      bodyRequestId !== undefined &&
      isValidRequestId(bodyRequestId) &&
      bodyRequestId !== headerReq.requestId
    ) {
      requestIdMismatch = true;
    }
  } else if (bodyRequestId !== undefined && isValidRequestId(bodyRequestId)) {
    effectiveRequestId = bodyRequestId;
  }

  const rawBodyTraceId = errObj["trace_id"];
  const bodyTraceId =
    typeof rawBodyTraceId === "string" && isValidTraceId(rawBodyTraceId)
      ? rawBodyTraceId
      : undefined;
  const traceId = bodyTraceId ?? headerTraceId;

  const rawRetryable = errObj["retryable"];
  const retryable = typeof rawRetryable === "boolean" ? rawRetryable : undefined;

  const rawRetryAfter = errObj["retry_after_seconds"];
  const bodyRetryAfter =
    typeof rawRetryAfter === "number" && Number.isFinite(rawRetryAfter) && rawRetryAfter >= 0
      ? rawRetryAfter
      : undefined;
  const retryAfterSeconds = bodyRetryAfter ?? parseRetryAfterHeader(headers);

  const details = errObj["details"];
  const violations = parseViolations(details);
  const commitState = parseCommitState(errObj["commit_state"]);

  return new AuthgebraApiError({
    status,
    code,
    message,
    requestId: effectiveRequestId,
    requestIdHeaderValid: headerReq.valid,
    requestIdMismatch,
    bodyRequestId,
    traceId,
    details,
    violations,
    retryable,
    retryAfterSeconds,
    commitState,
  });
}

function parseMeta(
  value: unknown,
  status: number,
  requestId?: string,
  traceId?: string,
): Meta | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isRecord(value) || typeof value["authz_revision"] !== "number") {
    throw new AuthgebraProtocolError({
      kind: "malformed_success_body",
      status,
      message: "invalid 'meta' object: numeric 'authz_revision' is required",
      requestId,
      traceId,
    });
  }
  const gen = value["snapshot_generation"];
  if (gen !== undefined && gen !== null && typeof gen !== "number") {
    throw new AuthgebraProtocolError({
      kind: "malformed_success_body",
      status,
      message: "invalid 'meta.snapshot_generation'",
      requestId,
      traceId,
    });
  }
  return {
    authz_revision: value["authz_revision"],
    snapshot_generation: gen ?? null,
  };
}

function parsePage(
  value: unknown,
  status: number,
  requestId?: string,
  traceId?: string,
): Page {
  if (!isRecord(value) || typeof value["has_more"] !== "boolean") {
    throw new AuthgebraProtocolError({
      kind: "malformed_success_body",
      status,
      message: "paged response requires 'page' object with boolean 'has_more'",
      requestId,
      traceId,
    });
  }
  const nextCursor = value["next_cursor"];
  if (nextCursor !== undefined && nextCursor !== null && typeof nextCursor !== "string") {
    throw new AuthgebraProtocolError({
      kind: "malformed_success_body",
      status,
      message: "invalid 'page.next_cursor'",
      requestId,
      traceId,
    });
  }
  return {
    has_more: value["has_more"],
    next_cursor: nextCursor ?? null,
  };
}

function validateSpecialContractFields(
  data: unknown,
  status: number,
  validateDecision: boolean | undefined,
  validateC2Checksum: "direct" | "baseline" | undefined,
  requestId?: string,
  traceId?: string,
): void {
  if (validateDecision) {
    if (!isRecord(data)) {
      throw new AuthgebraProtocolError({
        kind: "malformed_success_body",
        status,
        message: "check response data must be an object",
        requestId,
        traceId,
      });
    }
    const decision = data["decision"];
    if (decision !== "allow" && decision !== "deny") {
      throw new AuthgebraProtocolError({
        kind: "malformed_success_body",
        status,
        message: "check response 'decision' must be 'allow' or 'deny'",
        requestId,
        traceId,
      });
    }
  }

  if (validateC2Checksum === "direct") {
    if (!isRecord(data) || typeof data["checksum"] !== "string" || !isValidC2Checksum(data["checksum"])) {
      throw new AuthgebraProtocolError({
        kind: "invalid_c2_checksum",
        status,
        message: "expected C2 checksum matching ^c2:[0-9a-f]{64}$",
        requestId,
        traceId,
      });
    }
  } else if (validateC2Checksum === "baseline") {
    if (
      !isRecord(data) ||
      !isRecord(data["baseline"]) ||
      typeof data["baseline"]["checksum"] !== "string" ||
      !isValidC2Checksum(data["baseline"]["checksum"])
    ) {
      throw new AuthgebraProtocolError({
        kind: "invalid_c2_checksum",
        status,
        message: "expected baseline C2 checksum matching ^c2:[0-9a-f]{64}$",
        requestId,
        traceId,
      });
    }
  }
}

export interface DecodedEnvelope<T> {
  readonly data: T;
  readonly meta?: Meta;
  readonly metaRaw?: MetaRaw;
  readonly page?: Page;
}

export function decodeSuccessEnvelope<T>(
  rawText: string,
  status: number,
  envelope: EnvelopeKind,
  validateDecision: boolean | undefined,
  validateC2Checksum: "direct" | "baseline" | undefined,
  requestId?: string,
  traceId?: string,
): DecodedEnvelope<T> {
  // Parse once with unknown for strict runtime validation, then extract typed payload
  // without any TypeScript `as` assertion.
  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawText);
  } catch (cause) {
    throw new AuthgebraProtocolError({
      kind: "non_json_response",
      status,
      requestId,
      traceId,
      bodySnippet: sanitizeBodySnippet(rawText),
      cause,
    });
  }

  if (!isRecord(parsedUnknown)) {
    throw new AuthgebraProtocolError({
      kind: "malformed_success_body",
      status,
      message: "expected JSON object response",
      requestId,
      traceId,
      bodySnippet: sanitizeBodySnippet(rawText),
    });
  }

  if (envelope === "bare") {
    const typedPayload: T = JSON.parse(rawText);
    return { data: typedPayload };
  }

  if (!("data" in parsedUnknown) || parsedUnknown["data"] === undefined) {
    throw new AuthgebraProtocolError({
      kind: "malformed_success_body",
      status,
      message: "response envelope is missing required 'data' field",
      requestId,
      traceId,
      bodySnippet: sanitizeBodySnippet(rawText),
    });
  }

  if (envelope === "paged" && !Array.isArray(parsedUnknown["data"])) {
    throw new AuthgebraProtocolError({
      kind: "malformed_success_body",
      status,
      message: "paged response envelope requires array 'data' field",
      requestId,
      traceId,
      bodySnippet: sanitizeBodySnippet(rawText),
    });
  }

  const meta = parseMeta(parsedUnknown["meta"], status, requestId, traceId);
  const metaRaw = meta !== undefined ? extractRawMetaInts(rawText) : undefined;
  const page =
    envelope === "paged"
      ? parsePage(parsedUnknown["page"], status, requestId, traceId)
      : undefined;

  validateSpecialContractFields(
    parsedUnknown["data"],
    status,
    validateDecision,
    validateC2Checksum,
    requestId,
    traceId,
  );

  // `JSON.parse` returns `any` in TypeScript's standard library, allowing generic
  // extraction after our strict runtime validation above with zero `as` assertions.
  const typedEnvelope = JSON.parse(rawText);
  const data: T = typedEnvelope.data;

  return {
    data,
    meta,
    metaRaw,
    page,
  };
}
