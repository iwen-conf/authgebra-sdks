import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";

import {
  AuthgebraApiError,
  AuthgebraClient,
  AuthgebraPaginationError,
  AuthgebraProtocolError,
  AuthgebraTransportError,
  isAllowed,
} from "../dist/index.js";

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

describe("AuthgebraClient HTTP behavior against local mock server", () => {
  let server;
  let baseUrl;
  let handler = (_req, res) => {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        error: {
          code: "RESOURCE_NOT_FOUND",
          message: "unhandled test route",
          request_id: "req-default-0001",
        },
      }),
    );
  };

  before(async () => {
    server = http.createServer((req, res) => {
      Promise.resolve(handler(req, res)).catch((err) => {
        if (!res.headersSent) {
          res.writeHead(500, { "content-type": "application/json" });
        }
        res.end(String(err));
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  it("sends bearer, apiKey, cookie headers and supports skipAuth", async () => {
    const seen = [];
    handler = async (req, res) => {
      seen.push({
        url: req.url,
        method: req.method,
        authorization: req.headers["authorization"],
        apiKey: req.headers["x-custom-key"],
        cookie: req.headers["cookie"],
        userAgent: req.headers["user-agent"],
        requestId: req.headers["x-request-id"],
        traceparent: req.headers["traceparent"],
      });
      res.writeHead(200, {
        "content-type": "application/json",
        "x-request-id": "req-auth-test-01",
        "x-trace-id": "4bf92f3577b34da6a3ce929d0e0e4736",
      });
      res.end(JSON.stringify({ status: "ok" }));
    };

    const client = new AuthgebraClient({
      baseUrl,
      bearerToken: async () => "secret-jwt-token",
      apiKey: "secret-api-key",
      apiKeyHeader: "X-Custom-Key",
      cookie: "authgebra_refresh=refresh-cookie-val",
      userAgent: "app-test/1.0",
    });

    const first = await client.live();
    assert.equal(first.status, 200);
    assert.equal(first.data.status, "ok");
    assert.equal(first.requestId, "req-auth-test-01");
    assert.equal(first.traceId, "4bf92f3577b34da6a3ce929d0e0e4736");

    await client.live({ skipAuth: true });

    assert.equal(seen.length, 2);
    assert.equal(seen[0].authorization, "Bearer secret-jwt-token");
    assert.equal(seen[0].apiKey, "secret-api-key");
    assert.equal(seen[0].cookie, "authgebra_refresh=refresh-cookie-val");
    assert.match(seen[0].userAgent, /^authgebra-ts\/0\.2\.0 app-test\/1\.0$/);
    assert.match(seen[0].requestId, /^ts-[0-9a-f]{32}$/);
    assert.match(seen[0].traceparent, /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/);

    assert.equal(seen[1].authorization, undefined);
    assert.equal(seen[1].apiKey, undefined);
    assert.equal(seen[1].cookie, undefined);
  });

  it("handles check allow/deny, explain, and federatedLogin", async () => {
    handler = async (req, res) => {
      const body = JSON.parse(await readRequestBody(req));
      if (req.url === "/api/v1/authz/check") {
        const allow = body.permission === "document:read";
        res.writeHead(200, {
          "content-type": "application/json",
          "x-request-id": "req-check-00001",
          "x-authz-revision": "42",
        });
        res.end(
          JSON.stringify({
            data: {
              decision: allow ? "allow" : "deny",
              reason_code: allow ? "allow" : "no_applicable_allow",
              matched_policy: null,
            },
            meta: { authz_revision: 42, snapshot_generation: 7 },
          }),
        );
        return;
      }
      if (req.url === "/api/v1/authz/explain") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: {
              decision: "allow",
              reason_code: "allow",
              matched_policy: null,
              has_permission: true,
              evaluated_policies: [],
              truncated: false,
            },
            meta: { authz_revision: 42, snapshot_generation: 7 },
          }),
        );
        return;
      }
      if (req.url === "/api/v1/auth/federated/login") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: {
              status: "authenticated",
              access_token: "tok-fed-123",
              token_type: "Bearer",
              expires_in: 900,
            },
          }),
        );
        return;
      }
      res.writeHead(404).end();
    };

    const client = new AuthgebraClient({ baseUrl, bearerToken: "svc-token" });
    const allowRes = await client.check({
      subject_id: "00000000-0000-0000-0000-000000000001",
      permission: "document:read",
      resource: { resource_type_code: "document", external_id: "doc-1" },
    });
    assert.equal(isAllowed(allowRes), true);
    assert.equal(allowRes.data.decision, "allow");
    assert.equal(allowRes.meta?.authz_revision, 42);
    assert.equal(allowRes.authzRevisionHeader, "42");

    const denyRes = await client.check({
      subject_id: "00000000-0000-0000-0000-000000000001",
      permission: "document:delete",
      resource: { resource_type_code: "document", external_id: "doc-1" },
    });
    assert.equal(isAllowed(denyRes), false);
    assert.equal(denyRes.data.decision, "deny");
    assert.equal(denyRes.data.reason_code, "no_applicable_allow");

    const explainRes = await client.explain({
      subject_id: "00000000-0000-0000-0000-000000000001",
      permission: "document:read",
      resource: { resource_type_code: "document", external_id: "doc-1" },
    });
    assert.equal(explainRes.data.decision, "allow");
    assert.equal(explainRes.data.has_permission, true);

    const fedRes = await client.federatedLogin({
      subject_id: "00000000-0000-0000-0000-000000000001",
      method: "webauthn",
    });
    assert.equal(fedRes.data.status, "authenticated");
    assert.equal(fedRes.data.access_token, "tok-fed-123");
  });

  it("encodes path params, query params, If-Match, and Idempotency-Key accurately", async () => {
    const requests = [];
    handler = async (req, res) => {
      const body = await readRequestBody(req);
      requests.push({
        method: req.method,
        url: req.url,
        ifMatch: req.headers["if-match"],
        idempotencyKey: req.headers["idempotency-key"],
        body,
      });
      if (req.method === "GET" && req.url?.startsWith("/api/v1/audit")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [], page: { has_more: false, next_cursor: null } }));
        return;
      }
      if (req.method === "GET" && req.url?.startsWith("/api/v1/users/")) {
        res.writeHead(200, { "content-type": "application/json", etag: '"v3"' });
        res.end(
          JSON.stringify({
            data: {
              id: "user/a b?c",
              username: "alice",
              status: "active",
              mfa_enabled: false,
              version: 3,
              created_at: "2026-12-03T00:00:00Z",
              updated_at: "2026-12-03T00:00:00Z",
            },
          }),
        );
        return;
      }
      if (req.method === "PATCH") {
        res.writeHead(200, {
          "content-type": "application/json",
          etag: '"v4"',
          "idempotency-replayed": "true",
        });
        res.end(
          JSON.stringify({
            data: {
              id: "u-1",
              username: "alice",
              status: "active",
              mfa_enabled: false,
              version: 4,
              created_at: "2026-12-03T00:00:00Z",
              updated_at: "2026-12-03T00:00:00Z",
            },
          }),
        );
        return;
      }
      res.writeHead(404).end();
    };

    const client = new AuthgebraClient({ baseUrl, bearerToken: "tok" });

    await client.listAuditEvents({
      cursor: "cur+1/2",
      limit: 25,
      action: "policy.publish",
      request_id: "req-12345678",
      result: undefined,
    });
    assert.equal(
      requests[0].url,
      "/api/v1/audit?cursor=cur%2B1%2F2&limit=25&action=policy.publish&request_id=req-12345678",
    );

    const userRes = await client.getUser({ id: "user/a b?c" });
    assert.equal(requests[1].url, "/api/v1/users/user%2Fa%20b%3Fc");
    assert.equal(userRes.etag, '"v3"');

    const patchRes = await client.patchUser({
      id: "u-1",
      ifMatch: '"v3"',
      idempotencyKey: "idem-patch-1",
      body: { email: "alice@example.com" },
    });
    assert.equal(requests[2].method, "PATCH");
    assert.equal(requests[2].url, "/api/v1/users/u-1");
    assert.equal(requests[2].ifMatch, '"v3"');
    assert.equal(requests[2].idempotencyKey, "idem-patch-1");
    assert.equal(patchRes.replayed, true);
    assert.equal(patchRes.etag, '"v4"');
  });

  it("supports listEntities pagination, generation check, and CURSOR_STALE propagation", async () => {
    let callCount = 0;
    handler = async (req, res) => {
      const body = JSON.parse(await readRequestBody(req));
      callCount += 1;
      if (body.cursor === "stale-cursor") {
        res.writeHead(409, { "content-type": "application/json", "x-request-id": "req-stale-01" });
        res.end(
          JSON.stringify({
            error: {
              code: "CURSOR_STALE",
              message: "snapshot advanced",
              request_id: "req-stale-01",
            },
          }),
        );
        return;
      }
      if (body.cursor === "gen-change") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: [{ resource_type_code: "document", external_id: "doc-2" }],
            page: { has_more: false, next_cursor: null },
            meta: { authz_revision: 11, snapshot_generation: 99 },
          }),
        );
        return;
      }
      if (!body.cursor) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: [{ resource_type_code: "document", external_id: "doc-1" }],
            page: { has_more: true, next_cursor: body.resource_type === "drift" ? "gen-change" : "page-2" },
            meta: { authz_revision: 10, snapshot_generation: 5 },
          }),
        );
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          data: [{ resource_type_code: "document", external_id: "doc-2" }],
          page: { has_more: false, next_cursor: null },
          meta: { authz_revision: 10, snapshot_generation: 5 },
        }),
      );
    };

    const client = new AuthgebraClient({ baseUrl, bearerToken: "tok" });
    const single = await client.listEntities({
      subject_id: "00000000-0000-0000-0000-000000000001",
      permission: "document:read",
      resource_type: "document",
    });
    assert.equal(single.data.length, 1);
    assert.equal(single.page?.next_cursor, "page-2");

    const collected = [];
    for await (const page of client.iterateAuthorizedResources({
      subject_id: "00000000-0000-0000-0000-000000000001",
      permission: "document:read",
      resource_type: "document",
    })) {
      collected.push(...page.data.map((r) => r.external_id));
    }
    assert.deepEqual(collected, ["doc-1", "doc-2"]);

    await assert.rejects(
      async () => {
        for await (const _p of client.iterateAuthorizedResources({
          subject_id: "00000000-0000-0000-0000-000000000001",
          permission: "document:read",
          resource_type: "drift",
        })) {
          // consume
        }
      },
      (err) => err instanceof AuthgebraPaginationError && err.reason === "generation_changed",
    );

    await assert.rejects(
      () =>
        client.listEntities({
          subject_id: "00000000-0000-0000-0000-000000000001",
          permission: "document:read",
          resource_type: "document",
          cursor: "stale-cursor",
        }),
      (err) => err instanceof AuthgebraApiError && err.isCode("CURSOR_STALE"),
    );
    assert.ok(callCount >= 4);
  });

  it("retries bounded reads on 429/503 but never retries AUTHZ_RELOAD_PENDING writes", async () => {
    let attempts = 0;
    handler = async (req, res) => {
      attempts += 1;
      if (req.url === "/api/v1/authz/revision" && attempts === 1) {
        res.writeHead(429, {
          "content-type": "application/json",
          "retry-after": "0",
          "x-request-id": "req-rl-0001",
        });
        res.end(
          JSON.stringify({
            error: {
              code: "RATE_LIMITED",
              message: "slow down",
              request_id: "req-rl-0001",
              retryable: true,
              retry_after_seconds: 0,
            },
          }),
        );
        return;
      }
      if (req.url === "/api/v1/authz/revision") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: {
              status: "in_sync",
              committed_revision: 12,
              published_revision: 12,
              snapshot_generation: 3,
              lag: 0,
            },
          }),
        );
        return;
      }
      res.writeHead(503, { "content-type": "application/json", "x-request-id": "req-reload-01" });
      res.end(
        JSON.stringify({
          error: {
            code: "AUTHZ_RELOAD_PENDING",
            message: "committed but pending",
            request_id: "req-reload-01",
            retryable: false,
            commit_state: "committed_unpublished",
          },
        }),
      );
    };

    const client = new AuthgebraClient({
      baseUrl,
      bearerToken: "tok",
      retry: { maxRetries: 2, baseDelayMs: 5, maxDelayMs: 50, retryWrites: true },
    });

    const rev = await client.revision();
    assert.equal(attempts, 2);
    assert.equal(rev.data.published_revision, 12);

    attempts = 0;
    await assert.rejects(
      () =>
        client.createUser(
          { username: "bob", password: "Password123!" },
          { idempotencyKey: "idem-never-resend" },
        ),
      (err) =>
        err instanceof AuthgebraApiError &&
        err.isCode("AUTHZ_RELOAD_PENDING") &&
        err.isCommittedUnpublished(),
    );
    assert.equal(attempts, 1, "AUTHZ_RELOAD_PENDING must NEVER be resent");
  });

  it("enforces timeoutMs and AbortSignal cleanly", async () => {
    let seen = 0;
    handler = async (_req, res) => {
      seen += 1;
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (!res.writableEnded) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
      }
    };

    const client = new AuthgebraClient({
      baseUrl,
      timeoutMs: 50,
      retry: { maxRetries: 0 },
    });

    await assert.rejects(
      () => client.live(),
      (err) =>
        err instanceof AuthgebraTransportError &&
        err.kind === "timeout" &&
        err.commitState === undefined,
    );

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 25);
    seen = 0;
    await assert.rejects(
      () => client.live({ timeoutMs: 2000, signal: ac.signal }),
      (err) => err instanceof AuthgebraTransportError && err.kind === "aborted",
    );
    assert.equal(seen, 1, "caller abort must not retry");
  });

  it("validates C2 checksums on publishPolicy and rejects invalid formats", async () => {
    let checksumValue = `c2:${"a".repeat(64)}`;
    handler = async (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          data: {
            policy_id: "00000000-0000-0000-0000-000000000001",
            published_version: 1,
            bindings_repointed: 0,
            acknowledged: false,
            authz_revision: 5,
            snapshot_generation: 2,
            checksum: checksumValue,
          },
        }),
      );
    };

    const client = new AuthgebraClient({ baseUrl, bearerToken: "tok" });
    const ok = await client.publishPolicy({
      id: "00000000-0000-0000-0000-000000000001",
      ifMatch: '"1"',
      body: {},
    });
    assert.equal(ok.data.checksum, checksumValue);

    for (const bad of ["", "a".repeat(64), `v2:${"a".repeat(64)}`, `C2:${"a".repeat(64)}`, `c2:${"A".repeat(64)}`, `c2:${"a".repeat(63)}`]) {
      checksumValue = bad;
      await assert.rejects(
        () =>
          client.publishPolicy({
            id: "00000000-0000-0000-0000-000000000001",
            ifMatch: '"1"',
            body: {},
          }),
        (err) => err instanceof AuthgebraProtocolError && err.kind === "invalid_c2_checksum",
        `Expected invalid C2 checksum "${bad}" to throw AuthgebraProtocolError`,
      );
    }
  });
});
