# `@authgebra/sdk` (TypeScript / Node.js 20+)

Official TypeScript / Node.js 20+ Fetch-native client for the Authgebra `/api/v1` HTTP API.

It is a thin HTTP wrapper with **zero runtime dependencies**: it calls the Authgebra server and decodes responses without performing local RBAC/ABAC/ReBAC evaluation.

| Property | Value |
|---|---|
| Package | `@authgebra/sdk` (`v0.2.0`) |
| Runtime | Node.js `>= 20.0.0` (native `fetch`, ESM + `.d.ts`) |
| Runtime dependencies | `0` |
| API coverage | `102 / 102` OpenAPI `operationId`s (`207` schemas) |
| Contract digest | `sdks/contracts/openapi.json` (`069a98555159235009c2c99b864ad265522599df82296d7b07c656ca439a5b28`) |
| License | Proprietary (`LICENSE`) |

## Client setup

```ts
import { AuthgebraClient } from "@authgebra/sdk";

const client = new AuthgebraClient({
  baseUrl: "https://authgebra.example.com",
  bearerToken: async () => process.env.AUTHGEBRA_ACCESS_TOKEN,
  timeoutMs: 10_000,
});
```

Authentication options (`bearerToken`, `apiKey` + optional `apiKeyHeader`, and `cookie`) accept either a static string or a sync/async provider function called before each attempt. Pass `{ skipAuth: true }` on unauthenticated calls such as `live()`, `ready()`, `login()`, or `setupState()`.

## `check`

A `decision: "deny"` response is a normal resolved result and never throws.

```ts
import { AuthgebraClient, isAllowed } from "@authgebra/sdk";

const res = await client.check({
  subject_id: "0195a2c0-7f4e-7000-8000-000000000001",
  permission: "document:read",
  resource: {
    resource_type_code: "document",
    external_id: "doc-123",
  },
  context: { region: "cn-northwest" },
});

if (isAllowed(res)) {
  console.log("allowed at revision", res.metaRaw?.authz_revision);
} else {
  console.log("denied:", res.data.reason_code);
}
```

## `listEntities` / `listAuthorizedResources`

`listEntities` is a typed alias for `listAuthorizedResources` (`POST /api/v1/authz/list-resources`). Use `iterateAuthorizedResources` to walk pages lazily with automatic `snapshot_generation` consistency checks.

```ts
const page = await client.listEntities({
  subject_id: "0195a2c0-7f4e-7000-8000-000000000001",
  permission: "document:read",
  resource_type: "document",
  limit: 50,
});

for (const item of page.data) {
  console.log(item.resource_type_code, item.external_id);
}

for await (const next of client.iterateAuthorizedResources(
  {
    subject_id: "0195a2c0-7f4e-7000-8000-000000000001",
    permission: "document:read",
    resource_type: "document",
  },
  { maxPages: 20 },
)) {
  console.log("page items:", next.data.length, "has_more:", next.page?.has_more);
}
```

## `explain`

```ts
const trace = await client.explain({
  subject_id: "0195a2c0-7f4e-7000-8000-000000000001",
  permission: "document:read",
  resource: {
    resource_type_code: "document",
    external_id: "doc-123",
  },
});

console.log(trace.data.decision, trace.data.reason_code, trace.data.evaluated_policies);
```

## Error handling

Always branch on error class and `error.code`, never on `error.message`. `503 NOT_READY` is never converted into a `deny` decision.

```ts
import {
  AuthgebraApiError,
  AuthgebraProtocolError,
  AuthgebraTransportError,
} from "@authgebra/sdk";

try {
  await client.createUser(
    { username: "alice", password: "ChangeMe123!" },
    { idempotencyKey: "idem-user-alice-001" },
  );
} catch (err) {
  if (err instanceof AuthgebraApiError) {
    if (err.isCommittedUnpublished()) {
      // 503 AUTHZ_RELOAD_PENDING / IDENTITY_RELOAD_PENDING:
      // The write already committed. Do not resend; verify via reads.
      console.warn("committed_unpublished:", err.code, err.requestId);
    } else if (err.isCode("VALIDATION_ERROR")) {
      console.error("violations:", err.violations);
    } else {
      console.error("API error:", err.status, err.code, err.requestId, err.traceId);
    }
  } else if (err instanceof AuthgebraTransportError) {
    // Writes fail with commitState === "unknown"; never assume not committed.
    console.error("transport failure:", err.kind, err.commitState);
  } else if (err instanceof AuthgebraProtocolError) {
    console.error("protocol violation:", err.status, err.kind);
  }
}
```

## Development

```bash
npm run generate:check   # verify src/*.gen.ts matches ../contracts/openapi.json
npm run typecheck        # tsc --noEmit (strict + noUncheckedIndexedAccess)
npm test                 # build ESM + .d.ts and run parity, HTTP, and 25 fixture tests
```
