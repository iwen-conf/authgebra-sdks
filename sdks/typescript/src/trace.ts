const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,128}$/;
const TRACE_ID_RE = /^[0-9a-f]{32}$/;
const ALL_ZERO_TRACE_ID = "00000000000000000000000000000000";
const ALL_ZERO_SPAN_ID = "0000000000000000";
const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b !== undefined) {
      out += b.toString(16).padStart(2, "0");
    }
  }
  return out;
}

export function isValidRequestId(value: string): boolean {
  return REQUEST_ID_RE.test(value);
}

export function isValidTraceId(value: string): boolean {
  return TRACE_ID_RE.test(value) && value !== ALL_ZERO_TRACE_ID;
}

export function isValidTraceparent(value: string): boolean {
  const match = TRACEPARENT_RE.exec(value);
  if (match === null) {
    return false;
  }
  const traceId = match[1];
  const spanId = match[2];
  if (traceId === undefined || spanId === undefined) {
    return false;
  }
  return traceId !== ALL_ZERO_TRACE_ID && spanId !== ALL_ZERO_SPAN_ID;
}

export function extractTraceIdFromTraceparent(value: string): string | undefined {
  if (!isValidTraceparent(value)) {
    return undefined;
  }
  const match = TRACEPARENT_RE.exec(value);
  const traceId = match?.[1];
  return traceId !== undefined && isValidTraceId(traceId) ? traceId : undefined;
}

export function generateRequestId(): string {
  return `ts-${randomHex(16)}`;
}

export function generateTraceparent(existingTraceId?: string, flags = "01"): string {
  let traceId = existingTraceId !== undefined && isValidTraceId(existingTraceId)
    ? existingTraceId
    : randomHex(16);
  while (traceId === ALL_ZERO_TRACE_ID) {
    traceId = randomHex(16);
  }
  let spanId = randomHex(8);
  while (spanId === ALL_ZERO_SPAN_ID) {
    spanId = randomHex(8);
  }
  const normalizedFlags = /^[0-9a-f]{2}$/.test(flags) ? flags : "01";
  return `00-${traceId}-${spanId}-${normalizedFlags}`;
}

export function nextRetryTraceparent(currentTraceparent: string): string {
  const match = TRACEPARENT_RE.exec(currentTraceparent);
  if (match === null) {
    return generateTraceparent();
  }
  const traceId = match[1];
  const flags = match[3] ?? "01";
  return generateTraceparent(traceId, flags);
}
