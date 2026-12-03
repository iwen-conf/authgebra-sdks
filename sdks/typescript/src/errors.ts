import type { ApiErrorCode, CommitState, Violation } from "./models.gen.js";

export const KNOWN_ERROR_CODES: readonly ApiErrorCode[] = [
  "INVALID_REQUEST",
  "CURSOR_INVALID",
  "AUTH_REQUIRED",
  "INVALID_CREDENTIALS",
  "TOKEN_EXPIRED",
  "FORBIDDEN",
  "RESOURCE_NOT_FOUND",
  "REVISION_CONFLICT",
  "STATE_CONFLICT",
  "IDEMPOTENCY_CONFLICT",
  "IDEMPOTENCY_IN_PROGRESS",
  "CURSOR_STALE",
  "RESOURCE_ALIAS_COLLISION",
  "PRECONDITION_FAILED",
  "PAYLOAD_TOO_LARGE",
  "VALIDATION_ERROR",
  "POLICY_INVALID",
  "POLICY_TOO_COMPLEX",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "NOT_READY",
  "AUTHZ_RELOAD_PENDING",
  "IDENTITY_RELOAD_PENDING",
];

const KNOWN_ERROR_CODE_SET: ReadonlySet<string> = new Set(KNOWN_ERROR_CODES);

export function isKnownErrorCode(code: string): code is ApiErrorCode {
  return KNOWN_ERROR_CODE_SET.has(code);
}

export class AuthgebraError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AuthgebraError";
  }
}

export interface AuthgebraApiErrorInit {
  readonly status: number;
  readonly code: string;
  readonly message: string;
  readonly requestId?: string;
  readonly requestIdHeaderValid: boolean;
  readonly requestIdMismatch: boolean;
  readonly bodyRequestId?: string;
  readonly traceId?: string;
  readonly details?: unknown;
  readonly violations: readonly Violation[];
  readonly retryable?: boolean;
  readonly retryAfterSeconds?: number;
  readonly commitState?: CommitState;
}

export class AuthgebraApiError extends AuthgebraError {
  readonly status: number;
  readonly code: string;
  readonly knownCode: boolean;
  readonly requestId?: string;
  readonly requestIdHeaderValid: boolean;
  readonly requestIdMismatch: boolean;
  readonly bodyRequestId?: string;
  readonly traceId?: string;
  readonly details?: unknown;
  readonly violations: readonly Violation[];
  readonly retryable?: boolean;
  readonly retryAfterSeconds?: number;
  readonly commitState?: CommitState;

  constructor(init: AuthgebraApiErrorInit) {
    let summary = `authgebra: HTTP ${init.status} ${init.code}: ${init.message}`;
    if (init.requestId !== undefined) {
      summary += ` (request_id=${init.requestId}`;
      if (init.traceId !== undefined) {
        summary += ` trace_id=${init.traceId}`;
      }
      summary += ")";
    }
    super(summary);
    this.name = "AuthgebraApiError";
    this.status = init.status;
    this.code = init.code;
    this.knownCode = isKnownErrorCode(init.code);
    this.requestId = init.requestId;
    this.requestIdHeaderValid = init.requestIdHeaderValid;
    this.requestIdMismatch = init.requestIdMismatch;
    this.bodyRequestId = init.bodyRequestId;
    this.traceId = init.traceId;
    this.details = init.details;
    this.violations = init.violations;
    this.retryable = init.retryable;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.commitState = init.commitState;
  }

  isCode(code: ApiErrorCode | string): boolean {
    return this.code === code;
  }

  isCommittedUnpublished(): boolean {
    return this.commitState === "committed_unpublished";
  }
}

export type TransportErrorKind = "timeout" | "aborted" | "connection_reset" | "network";

export interface AuthgebraTransportErrorInit {
  readonly kind: TransportErrorKind;
  readonly method: string;
  readonly path: string;
  readonly commitState?: "unknown";
  readonly attempts: number;
  readonly message?: string;
  readonly cause?: unknown;
}

export class AuthgebraTransportError extends AuthgebraError {
  readonly kind: TransportErrorKind;
  readonly method: string;
  readonly path: string;
  readonly commitState?: "unknown";
  readonly attempts: number;

  constructor(init: AuthgebraTransportErrorInit) {
    const detail = init.message ?? init.kind;
    super(`authgebra: ${init.method} ${init.path}: ${init.kind}: ${detail}`, {
      cause: init.cause,
    });
    this.name = "AuthgebraTransportError";
    this.kind = init.kind;
    this.method = init.method;
    this.path = init.path;
    this.commitState = init.commitState;
    this.attempts = init.attempts;
  }
}

export type ProtocolErrorKind =
  | "non_json_response"
  | "malformed_error_body"
  | "malformed_success_body"
  | "response_too_large"
  | "invalid_c2_checksum";

export interface AuthgebraProtocolErrorInit {
  readonly kind: ProtocolErrorKind;
  readonly status: number;
  readonly message?: string;
  readonly requestId?: string;
  readonly traceId?: string;
  readonly bodySnippet?: string;
  readonly cause?: unknown;
}

export class AuthgebraProtocolError extends AuthgebraError {
  readonly kind: ProtocolErrorKind;
  readonly status: number;
  readonly requestId?: string;
  readonly traceId?: string;
  readonly bodySnippet?: string;

  constructor(init: AuthgebraProtocolErrorInit) {
    const detail = init.message !== undefined ? `: ${init.message}` : "";
    super(`authgebra: HTTP ${init.status}: ${init.kind}${detail}`, {
      cause: init.cause,
    });
    this.name = "AuthgebraProtocolError";
    this.kind = init.kind;
    this.status = init.status;
    this.requestId = init.requestId;
    this.traceId = init.traceId;
    this.bodySnippet = init.bodySnippet;
  }
}

export type PaginationErrorReason = "max_pages_exceeded" | "generation_changed";

export class AuthgebraPaginationError extends AuthgebraError {
  readonly reason: PaginationErrorReason;

  constructor(reason: PaginationErrorReason, message: string) {
    super(`authgebra: pagination stopped (${reason}): ${message}`);
    this.name = "AuthgebraPaginationError";
    this.reason = reason;
  }
}
