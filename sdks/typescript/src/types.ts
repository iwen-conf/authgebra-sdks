import type { CheckResponse, Meta, Page } from "./models.gen.js";

export const SDK_VERSION = "0.2.0";

export type SecretProvider = string | (() => string | undefined | Promise<string | undefined>);

export interface RetryOptions {
  /** Maximum retry attempts after the initial request for read operations (default: 2, capped at 10). */
  readonly maxRetries?: number;
  /** Initial backoff delay in milliseconds (default: 100). */
  readonly baseDelayMs?: number;
  /** Maximum backoff delay in milliseconds, also caps Retry-After waits (default: 5000). */
  readonly maxDelayMs?: number;
  /** Allow retrying mutating requests when an Idempotency-Key is present (default: false). */
  readonly retryWrites?: boolean;
}

export interface AuthgebraClientOptions {
  /** Authgebra server base URL, e.g. "https://authgebra.example.com". */
  readonly baseUrl: string;
  /** Bearer token or async provider sent in `Authorization: Bearer <token>`. */
  readonly bearerToken?: SecretProvider;
  /** API key or async provider sent in `apiKeyHeader` (default: `X-API-Key`). */
  readonly apiKey?: SecretProvider;
  /** Header name used when `apiKey` is configured (default: `X-API-Key`). */
  readonly apiKeyHeader?: string;
  /** Cookie header value or async provider (e.g. `authgebra_refresh=...`). */
  readonly cookie?: SecretProvider;
  /** Default per-attempt timeout in milliseconds (default: 30000). */
  readonly timeoutMs?: number;
  /** Maximum response body size in bytes (default: 8 MiB). */
  readonly maxResponseBytes?: number;
  /** Additional default headers sent on every request. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Optional suffix appended to `User-Agent: authgebra-ts/<version>`. */
  readonly userAgent?: string;
  /** Custom Fetch implementation (defaults to `globalThis.fetch`). */
  readonly fetch?: typeof globalThis.fetch;
  /** Bounded retry configuration. */
  readonly retry?: RetryOptions;
}

export interface RequestOptions {
  /** External AbortSignal for cancelling this call. */
  readonly signal?: AbortSignal;
  /** Per-call timeout override in milliseconds. */
  readonly timeoutMs?: number;
  /** Additional headers for this call only. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Explicit `Idempotency-Key` header for mutating operations. */
  readonly idempotencyKey?: string;
  /** Explicit `If-Match` header for optimistic concurrency control. */
  readonly ifMatch?: string;
  /** Optional `X-Request-ID` (invalid values are replaced with a generated ID). */
  readonly requestId?: string;
  /** Optional W3C `traceparent` header (invalid values fail before sending). */
  readonly traceparent?: string;
  /** Optional W3C `tracestate` header. */
  readonly tracestate?: string;
  /** Omit configured auth headers (`Authorization`, `X-API-Key`, `Cookie`) for this call. */
  readonly skipAuth?: boolean;
  /** Per-call override for retrying mutating operations with an Idempotency-Key. */
  readonly retryWrites?: boolean;
}

export interface PaginateOptions extends RequestOptions {
  /** Maximum number of pages to fetch before throwing AuthgebraPaginationError (default: 100). */
  readonly maxPages?: number;
}

export interface MetaRaw {
  readonly authz_revision: string;
  readonly snapshot_generation?: string;
}

export interface AuthgebraResult<T> {
  readonly data: T;
  readonly meta?: Meta;
  /** Lossless base-10 integer strings for 64-bit `meta` counters parsed directly from raw JSON bytes. */
  readonly metaRaw?: MetaRaw;
  readonly page?: Page;
  readonly status: number;
  readonly requestId?: string;
  readonly traceId?: string;
  readonly etag?: string;
  readonly replayed: boolean;
  readonly authzRevisionHeader?: string;
  readonly headers: Headers;
}

export type EnvelopeKind = "data" | "paged" | "bare";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryParamValue = string | number | boolean | null | undefined;

export interface OperationSpec {
  readonly operationId: string;
  readonly methodName: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly mutating: boolean;
  readonly envelope: EnvelopeKind;
  readonly validateDecision?: boolean;
  readonly validateC2Checksum?: "direct" | "baseline";
}

export function isAllowed(result: AuthgebraResult<CheckResponse>): boolean {
  return result.data.decision === "allow";
}
