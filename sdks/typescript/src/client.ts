import { AuthgebraPaginationError } from "./errors.js";
import type { AuthzResourceRef, ListResourcesRequest } from "./models.gen.js";
import { AuthgebraOperationsBase } from "./operations.gen.js";
import { AuthgebraTransport } from "./transport.js";
import type {
  AuthgebraClientOptions,
  AuthgebraResult,
  PaginateOptions,
  RequestOptions,
} from "./types.js";

const DEFAULT_MAX_PAGES = 100;

/**
 * Official Authgebra `/api/v1` HTTP client (Node.js 20+ / Fetch-native).
 *
 * Thin wrapper around the Authgebra HTTP API: performs no local RBAC/ABAC/ReBAC
 * evaluation. A `decision: "deny"` response is a normal resolved result and never throws.
 */
export class AuthgebraClient extends AuthgebraOperationsBase {
  protected readonly transport: AuthgebraTransport;

  constructor(options: AuthgebraClientOptions) {
    super();
    this.transport = new AuthgebraTransport(options);
  }

  /**
   * Typed alias for {@link listAuthorizedResources} (`POST /api/v1/authz/list-resources`).
   */
  listEntities(
    body: ListResourcesRequest,
    options?: RequestOptions,
  ): Promise<AuthgebraResult<AuthzResourceRef[]>> {
    return this.listAuthorizedResources(body, options);
  }

  /**
   * Lazily iterates pages of authorized resources while enforcing a page limit and
   * snapshot-generation stability. `CURSOR_STALE` errors are propagated directly to the
   * caller and never restarted silently.
   */
  async *iterateAuthorizedResources(
    body: ListResourcesRequest,
    options?: PaginateOptions,
  ): AsyncGenerator<AuthgebraResult<AuthzResourceRef[]>, void, void> {
    const rawMax = options?.maxPages ?? DEFAULT_MAX_PAGES;
    const maxPages = rawMax > 0 ? Math.trunc(rawMax) : DEFAULT_MAX_PAGES;

    let cursor: string | null | undefined = body.cursor;
    let firstGeneration: string | undefined;
    let fetched = 0;

    for (;;) {
      if (fetched >= maxPages) {
        throw new AuthgebraPaginationError(
          "max_pages_exceeded",
          `exceeded maxPages limit of ${maxPages}`,
        );
      }

      const pageRequest: ListResourcesRequest =
        cursor !== undefined ? { ...body, cursor } : { ...body };
      const result = await this.listAuthorizedResources(pageRequest, options);
      fetched += 1;

      const currentGeneration =
        result.metaRaw?.snapshot_generation ??
        (result.meta?.snapshot_generation !== undefined && result.meta.snapshot_generation !== null
          ? String(result.meta.snapshot_generation)
          : undefined);

      if (currentGeneration !== undefined) {
        if (firstGeneration === undefined) {
          firstGeneration = currentGeneration;
        } else if (firstGeneration !== currentGeneration) {
          throw new AuthgebraPaginationError(
            "generation_changed",
            `snapshot_generation changed from ${firstGeneration} to ${currentGeneration}`,
          );
        }
      }

      yield result;

      if (
        result.page === undefined ||
        !result.page.has_more ||
        result.page.next_cursor === undefined ||
        result.page.next_cursor === null
      ) {
        return;
      }

      cursor = result.page.next_cursor;
    }
  }
}
