import {
  AuthgebraApiError,
  AuthgebraError,
  AuthgebraTransportError,
} from "./errors.js";
import {
  decodeSuccessEnvelope,
  parseApiErrorResponse,
  readBoundedText,
  resolveHeaderRequestId,
  resolveHeaderTraceId,
} from "./json.js";
import {
  generateRequestId,
  generateTraceparent,
  isValidRequestId,
  isValidTraceparent,
  nextRetryTraceparent,
} from "./trace.js";
import {
  SDK_VERSION,
  type AuthgebraClientOptions,
  type AuthgebraResult,
  type OperationSpec,
  type QueryParamValue,
  type RequestOptions,
  type SecretProvider,
} from "./types.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_RETRIES = 2;
const HARD_MAX_RETRIES = 10;
const DEFAULT_BASE_DELAY_MS = 100;
const DEFAULT_MAX_DELAY_MS = 5_000;

export interface ExecuteRequestArgs {
  readonly pathParams?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, QueryParamValue>>;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly body?: unknown;
  readonly options?: RequestOptions;
}

interface NormalizedRetry {
  readonly maxRetries: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly retryWrites: boolean;
}

function normalizeRetry(options?: AuthgebraClientOptions["retry"]): NormalizedRetry {
  const rawMax = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
  const maxRetries = Math.max(0, Math.min(HARD_MAX_RETRIES, Math.trunc(rawMax)));
  const baseDelayMs = Math.max(1, Math.trunc(options?.baseDelayMs ?? DEFAULT_BASE_DELAY_MS));
  const maxDelayMs = Math.max(baseDelayMs, Math.trunc(options?.maxDelayMs ?? DEFAULT_MAX_DELAY_MS));
  return {
    maxRetries,
    baseDelayMs,
    maxDelayMs,
    retryWrites: options?.retryWrites === true,
  };
}

function parseBaseUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new AuthgebraError("authgebra: baseUrl is required");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (cause) {
    throw new AuthgebraError(`authgebra: invalid baseUrl "${trimmed}"`, { cause });
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.host.length === 0) {
    throw new AuthgebraError(`authgebra: baseUrl must use http or https with a valid host`);
  }
  return parsed;
}

async function resolveSecret(provider: SecretProvider | undefined): Promise<string | undefined> {
  if (provider === undefined) {
    return undefined;
  }
  const value = typeof provider === "function" ? await provider() : provider;
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error("aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isConnectionResetCause(cause: unknown): boolean {
  let cur: unknown = cause;
  for (let depth = 0; depth < 4 && cur !== null && cur !== undefined; depth += 1) {
    if (typeof cur === "object") {
      if ("code" in cur) {
        const code = cur.code;
        if (
          code === "ECONNRESET" ||
          code === "EPIPE" ||
          code === "UND_ERR_SOCKET" ||
          code === "UND_ERR_CLOSED"
        ) {
          return true;
        }
      }
      if ("cause" in cur) {
        cur = cur.cause;
        continue;
      }
    }
    break;
  }
  return false;
}

function classifyTransportError(
  callerAborted: boolean,
  timedOut: boolean,
  cause: unknown,
): "timeout" | "aborted" | "connection_reset" | "network" {
  if (callerAborted) {
    return "aborted";
  }
  if (timedOut) {
    return "timeout";
  }
  if (isConnectionResetCause(cause)) {
    return "connection_reset";
  }
  return "network";
}

function computeBackoffMs(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
  const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(exponential * 0.25)));
  return Math.min(maxDelayMs, exponential + jitter);
}

export class AuthgebraTransport {
  private readonly baseUrl: URL;
  private readonly bearerToken?: SecretProvider;
  private readonly apiKey?: SecretProvider;
  private readonly apiKeyHeader: string;
  private readonly cookie?: SecretProvider;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly defaultHeaders: Readonly<Record<string, string>>;
  private readonly userAgent: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly retry: NormalizedRetry;

  constructor(options: AuthgebraClientOptions) {
    this.baseUrl = parseBaseUrl(options.baseUrl);
    this.bearerToken = options.bearerToken;
    this.apiKey = options.apiKey;
    this.apiKeyHeader = (options.apiKeyHeader ?? "X-API-Key").trim() || "X-API-Key";
    this.cookie = options.cookie;
    this.timeoutMs =
      options.timeoutMs !== undefined && options.timeoutMs > 0
        ? Math.trunc(options.timeoutMs)
        : DEFAULT_TIMEOUT_MS;
    this.maxResponseBytes =
      options.maxResponseBytes !== undefined && options.maxResponseBytes > 0
        ? Math.trunc(options.maxResponseBytes)
        : DEFAULT_MAX_RESPONSE_BYTES;
    this.defaultHeaders = options.headers ?? {};
    const baseUa = `authgebra-ts/${SDK_VERSION}`;
    const suffix = options.userAgent?.trim();
    this.userAgent = suffix !== undefined && suffix.length > 0 ? `${baseUa} ${suffix}` : baseUa;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    if (typeof this.fetchImpl !== "function") {
      throw new AuthgebraError("authgebra: global fetch is unavailable; pass options.fetch");
    }
    this.retry = normalizeRetry(options.retry);
  }

  buildUrl(
    spec: OperationSpec,
    pathParams?: Readonly<Record<string, string>>,
    query?: Readonly<Record<string, QueryParamValue>>,
  ): string {
    let interpolatedPath = spec.path;
    if (pathParams !== undefined) {
      for (const [key, value] of Object.entries(pathParams)) {
        if (value.length === 0) {
          throw new AuthgebraError(
            `authgebra: empty path parameter "${key}" for ${spec.operationId}`,
          );
        }
        interpolatedPath = interpolatedPath.replaceAll(`{${key}}`, encodeURIComponent(value));
      }
    }
    if (interpolatedPath.includes("{") || interpolatedPath.includes("}")) {
      throw new AuthgebraError(
        `authgebra: unresolved path parameter in template "${spec.path}" for ${spec.operationId}`,
      );
    }

    const basePath = this.baseUrl.pathname.endsWith("/")
      ? this.baseUrl.pathname.slice(0, -1)
      : this.baseUrl.pathname;
    const url = new URL(this.baseUrl.origin);
    url.pathname = `${basePath}${interpolatedPath}`;

    if (query !== undefined) {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) {
          continue;
        }
        search.set(key, String(value));
      }
      const encoded = search.toString();
      if (encoded.length > 0) {
        url.search = encoded;
      }
    }

    return url.toString();
  }

  async execute<T>(spec: OperationSpec, args: ExecuteRequestArgs = {}): Promise<AuthgebraResult<T>> {
    const opts = args.options;
    const targetUrl = this.buildUrl(spec, args.pathParams, args.query);

    let serializedBody: string | undefined;
    if (args.body !== undefined) {
      try {
        serializedBody = JSON.stringify(args.body);
      } catch (cause) {
        throw new AuthgebraError(
          `authgebra: failed to serialize request body for ${spec.operationId}`,
          { cause },
        );
      }
    }

    const requestId =
      opts?.requestId !== undefined && isValidRequestId(opts.requestId)
        ? opts.requestId
        : generateRequestId();

    let traceparent: string;
    if (opts?.traceparent !== undefined) {
      if (!isValidTraceparent(opts.traceparent)) {
        throw new AuthgebraError("authgebra: invalid W3C traceparent header");
      }
      traceparent = opts.traceparent;
    } else {
      traceparent = generateTraceparent();
    }

    const idempotencyKey =
      args.headers?.["Idempotency-Key"] ?? opts?.idempotencyKey;
    const ifMatch = args.headers?.["If-Match"] ?? opts?.ifMatch;

    const retryWrites = opts?.retryWrites ?? this.retry.retryWrites;
    const canRetry = !spec.mutating || (retryWrites && idempotencyKey !== undefined && idempotencyKey.length > 0);
    const maxAttempts = canRetry ? 1 + this.retry.maxRetries : 1;
    const attemptTimeoutMs =
      opts?.timeoutMs !== undefined && opts.timeoutMs > 0
        ? Math.trunc(opts.timeoutMs)
        : this.timeoutMs;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) {
        traceparent = nextRetryTraceparent(traceparent);
      }

      const headers = new Headers();
      for (const [k, v] of Object.entries(this.defaultHeaders)) {
        headers.set(k, v);
      }
      if (opts?.headers !== undefined) {
        for (const [k, v] of Object.entries(opts.headers)) {
          headers.set(k, v);
        }
      }
      if (args.headers !== undefined) {
        for (const [k, v] of Object.entries(args.headers)) {
          if (v !== undefined) {
            headers.set(k, v);
          }
        }
      }

      headers.set("Accept", "application/json");
      headers.set("User-Agent", this.userAgent);
      headers.set("X-Request-ID", requestId);
      headers.set("traceparent", traceparent);
      if (opts?.tracestate !== undefined && opts.tracestate.length > 0) {
        headers.set("tracestate", opts.tracestate);
      }
      if (serializedBody !== undefined) {
        headers.set("Content-Type", "application/json; charset=utf-8");
      }
      if (idempotencyKey !== undefined && idempotencyKey.length > 0) {
        headers.set("Idempotency-Key", idempotencyKey);
      }
      if (ifMatch !== undefined && ifMatch.length > 0) {
        headers.set("If-Match", ifMatch);
      }

      if (opts?.skipAuth !== true) {
        const token = await resolveSecret(this.bearerToken);
        if (token !== undefined) {
          headers.set("Authorization", `Bearer ${token}`);
        }
        const apiKey = await resolveSecret(this.apiKey);
        if (apiKey !== undefined) {
          headers.set(this.apiKeyHeader, apiKey);
        }
        const cookie = await resolveSecret(this.cookie);
        if (cookie !== undefined) {
          headers.set("Cookie", cookie);
        }
      }

      const controller = new AbortController();
      let timedOut = false;
      let callerAborted = false;

      const onExternalAbort = (): void => {
        callerAborted = true;
        controller.abort();
      };
      if (opts?.signal !== undefined) {
        if (opts.signal.aborted) {
          throw new AuthgebraTransportError({
            kind: "aborted",
            method: spec.method,
            path: spec.path,
            commitState: spec.mutating ? "unknown" : undefined,
            attempts: attempt + 1,
            message: "request aborted by caller signal",
          });
        }
        opts.signal.addEventListener("abort", onExternalAbort, { once: true });
      }

      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, attemptTimeoutMs);

      let response: Response;
      try {
        response = await this.fetchImpl(targetUrl, {
          method: spec.method,
          headers,
          body: serializedBody,
          signal: controller.signal,
        });
      } catch (cause) {
        clearTimeout(timer);
        opts?.signal?.removeEventListener("abort", onExternalAbort);

        const kind = classifyTransportError(callerAborted, timedOut, cause);
        const err = new AuthgebraTransportError({
          kind,
          method: spec.method,
          path: spec.path,
          commitState: spec.mutating ? "unknown" : undefined,
          attempts: attempt + 1,
          message:
            kind === "timeout"
              ? `request timed out after ${attemptTimeoutMs}ms`
              : kind === "aborted"
                ? "request aborted by caller signal"
                : kind === "connection_reset"
                  ? "connection reset by peer"
                  : "network request failed",
          cause,
        });

        const shouldRetryTransport =
          canRetry && kind !== "aborted" && attempt + 1 < maxAttempts;
        if (!shouldRetryTransport) {
          throw err;
        }
        const delayMs = computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs);
        try {
          await sleepWithAbort(delayMs, opts?.signal);
        } catch {
          throw err;
        }
        continue;
      }

      const headerReq = resolveHeaderRequestId(response.headers);
      const headerTraceId = resolveHeaderTraceId(response.headers);

      let rawText: string;
      try {
        rawText = await readBoundedText(
          response,
          this.maxResponseBytes,
          headerReq.requestId,
          headerTraceId,
        );
      } catch (cause) {
        clearTimeout(timer);
        opts?.signal?.removeEventListener("abort", onExternalAbort);
        if (cause instanceof AuthgebraError) {
          throw cause;
        }
        const kind = classifyTransportError(callerAborted, timedOut, cause);
        const err = new AuthgebraTransportError({
          kind,
          method: spec.method,
          path: spec.path,
          commitState: spec.mutating ? "unknown" : undefined,
          attempts: attempt + 1,
          message: "failed while reading response body",
          cause,
        });
        const shouldRetryRead = canRetry && kind !== "aborted" && attempt + 1 < maxAttempts;
        if (!shouldRetryRead) {
          throw err;
        }
        const delayMs = computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs);
        try {
          await sleepWithAbort(delayMs, opts?.signal);
        } catch {
          throw err;
        }
        continue;
      } finally {
        clearTimeout(timer);
        opts?.signal?.removeEventListener("abort", onExternalAbort);
      }

      if (response.status >= 200 && response.status < 300) {
        const decoded = decodeSuccessEnvelope<T>(
          rawText,
          response.status,
          spec.envelope,
          spec.validateDecision,
          spec.validateC2Checksum,
          headerReq.requestId,
          headerTraceId,
        );

        const etagRaw = response.headers.get("etag");
        const replayedRaw = response.headers.get("idempotency-replayed");
        const revHeaderRaw = response.headers.get("x-authz-revision");

        return {
          data: decoded.data,
          meta: decoded.meta,
          metaRaw: decoded.metaRaw,
          page: decoded.page,
          status: response.status,
          requestId: headerReq.requestId,
          traceId: headerTraceId,
          etag: etagRaw !== null && etagRaw.length > 0 ? etagRaw : undefined,
          replayed: replayedRaw?.trim().toLowerCase() === "true",
          authzRevisionHeader:
            revHeaderRaw !== null && revHeaderRaw.trim().length > 0
              ? revHeaderRaw.trim()
              : undefined,
          headers: response.headers,
        };
      }

      const apiError = parseApiErrorResponse(response.status, response.headers, rawText);
      const retryDelayMs = this.retryDelayForApiError(apiError, spec.mutating, canRetry, attempt, maxAttempts);
      if (retryDelayMs === undefined) {
        throw apiError;
      }
      try {
        await sleepWithAbort(retryDelayMs, opts?.signal);
      } catch {
        throw apiError;
      }
    }

    throw new AuthgebraError(`authgebra: exhausted attempts for ${spec.operationId}`);
  }

  private retryDelayForApiError(
    error: AuthgebraApiError,
    mutating: boolean,
    canRetry: boolean,
    attempt: number,
    maxAttempts: number,
  ): number | undefined {
    if (!canRetry || attempt + 1 >= maxAttempts) {
      return undefined;
    }
    if (error.isCode("AUTHZ_RELOAD_PENDING") || error.isCode("IDENTITY_RELOAD_PENDING")) {
      return undefined;
    }
    if (mutating) {
      if (error.isCode("NOT_READY") || error.isCode("IDEMPOTENCY_IN_PROGRESS")) {
        return computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs);
      }
      return undefined;
    }
    if (error.isCode("RATE_LIMITED")) {
      if (error.retryAfterSeconds !== undefined) {
        return Math.min(this.retry.maxDelayMs, error.retryAfterSeconds * 1000);
      }
      return computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs);
    }
    if (error.isCode("NOT_READY")) {
      return computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs);
    }
    return undefined;
  }
}
