import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AuthgebraApiError,
  AuthgebraClient,
  AuthgebraProtocolError,
  AuthgebraTransportError,
} from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = resolve(here, "../../fixtures/cases");
const fixtureFiles = readdirSync(fixturesDir)
  .filter((f) => f.endsWith(".json"))
  .sort();

function readBodyBytes(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

describe("Shared cross-language conformance fixtures (25/25)", () => {
  let server;
  let baseUrl;
  let currentCase = null;
  let observedRequests = 0;
  let lastRequestBodyUtf8 = "";

  before(async () => {
    server = http.createServer(async (req, res) => {
      observedRequests += 1;
      const bytes = await readBodyBytes(req);
      lastRequestBodyUtf8 = bytes.toString("utf-8");

      const fx = currentCase;
      if (!fx) {
        res.writeHead(500).end("no fixture");
        return;
      }

      if (fx.fault === "timeout") {
        await new Promise((r) => setTimeout(r, 400));
        if (!res.writableEnded) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end("{}");
        }
        return;
      }
      if (fx.fault === "reset") {
        req.socket.destroy();
        return;
      }

      const resp = fx.response;
      const status = resp.status;
      const rawHeaders = resp.headers ?? {};
      const outHeaders = {};
      for (const [k, v] of Object.entries(rawHeaders)) {
        outHeaders[k] = v;
      }
      if (!Object.keys(outHeaders).some((k) => k.toLowerCase() === "content-type")) {
        outHeaders["content-type"] = "application/json";
      }

      // Some fixtures intentionally send invalid header characters (e.g. tab in x-request-id).
      // Use raw socket write if Node rejects control characters in res.writeHead.
      try {
        res.writeHead(status, outHeaders);
        if (typeof resp.body_raw === "string") {
          res.end(resp.body_raw);
        } else {
          res.end(JSON.stringify(resp.body));
        }
      } catch {
        const bodyStr = typeof resp.body_raw === "string" ? resp.body_raw : JSON.stringify(resp.body);
        const bodyBuf = Buffer.from(bodyStr, "utf-8");
        const headerLines = [
          `HTTP/1.1 ${status} Fixture`,
          `Content-Length: ${bodyBuf.byteLength}`,
          "Connection: close",
          ...Object.entries(outHeaders).map(([k, v]) => `${k}: ${v}`),
        ];
        req.socket.write(`${headerLines.join("\r\n")}\r\n\r\n`);
        req.socket.end(bodyBuf);
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  assert.equal(fixtureFiles.length, 25, "Expected 25 shared conformance fixtures");

  for (const file of fixtureFiles) {
    const fx = JSON.parse(readFileSync(resolve(fixturesDir, file), "utf-8"));
    it(`fixture ${fx.id}: ${fx.description}`, async () => {
      currentCase = fx;
      observedRequests = 0;
      lastRequestBodyUtf8 = "";

      const client = new AuthgebraClient({
        baseUrl,
        bearerToken: "fixture-token",
        timeoutMs: fx.fault === "timeout" ? 60 : 5000,
        retry: { maxRetries: 0, retryWrites: false },
      });

      const invoke = () => {
        const reqMeta = fx.request ?? {};
        const idem = reqMeta.idempotency_key ?? undefined;
        switch (fx.operation) {
          case "authz.check":
            return client.check({
              subject_id: "00000000-0000-0000-0000-000000000001",
              permission: "document:read",
              resource: { resource_type_code: "document", external_id: "doc-1" },
            });
          case "authz.list_resources":
            return client.listAuthorizedResources({
              subject_id: "00000000-0000-0000-0000-000000000001",
              permission: "document:read",
              resource_type: "document",
            });
          case "users.create":
            return client.createUser(
              reqMeta.body ?? { username: "alice", password: "Password123!" },
              idem ? { idempotencyKey: idem } : undefined,
            );
          case "users.update":
            return client.patchUser({
              id: "00000000-0000-0000-0000-000000000001",
              ifMatch: '"1"',
              body: { email: "alice@example.com" },
            });
          case "users.list":
            return client.listUsers();
          case "auth.change_password":
            return client.changePassword({
              current_password: "OldPassword123!",
              new_password: "NewPassword123!",
            });
          default:
            throw new Error(`Unsupported fixture operation: ${fx.operation}`);
        }
      };

      const exp = fx.expect;
      if (exp.kind === "ok") {
        const res = await invoke();
        if ("decision" in exp) {
          assert.equal(res.data.decision, exp.decision);
        }
        if ("authz_revision" in exp) {
          if (exp.authz_revision === null) {
            assert.equal(res.meta, undefined);
          } else {
            assert.equal(res.metaRaw?.authz_revision, String(exp.authz_revision));
          }
        }
        if ("snapshot_generation" in exp) {
          if (exp.snapshot_generation === null) {
            assert.equal(res.meta?.snapshot_generation ?? null, null);
          } else {
            assert.equal(res.metaRaw?.snapshot_generation, String(exp.snapshot_generation));
          }
        }
        if ("request_id" in exp) {
          assert.equal(res.requestId ?? null, exp.request_id);
        }
        if ("trace_id" in exp) {
          assert.equal(res.traceId ?? null, exp.trace_id);
        }
        if ("has_more" in exp) {
          assert.equal(res.page?.has_more, exp.has_more);
        }
        if ("echo_username" in exp) {
          assert.equal(res.data.username, exp.echo_username);
        }
        if (exp.request_body_utf8_exact) {
          assert.ok(lastRequestBodyUtf8.includes(fx.request.body.username));
        }
      } else if (exp.kind === "api_error") {
        let caught;
        try {
          await invoke();
        } catch (err) {
          caught = err;
        }
        assert.ok(caught instanceof AuthgebraApiError, `Expected AuthgebraApiError, got ${caught}`);
        assert.equal(caught.status, exp.status);
        assert.equal(caught.code, exp.code);
        assert.equal(caught.knownCode, exp.known_code);
        assert.equal(caught.requestId ?? null, exp.request_id);
        assert.equal(caught.traceId ?? null, exp.trace_id);
        assert.equal(caught.retryable ?? null, exp.retryable);
        assert.equal(caught.retryAfterSeconds ?? null, exp.retry_after_seconds);
        assert.equal(caught.commitState ?? null, exp.commit_state);
        if ("request_id_header_valid" in exp) {
          assert.equal(caught.requestIdHeaderValid, exp.request_id_header_valid);
        }
        if ("request_id_mismatch" in exp) {
          assert.equal(caught.requestIdMismatch, exp.request_id_mismatch);
        }
        if ("body_request_id" in exp) {
          assert.equal(caught.bodyRequestId ?? null, exp.body_request_id);
        }
        if ("violations" in exp) {
          assert.equal(caught.violations.length, exp.violations.length);
          for (let i = 0; i < exp.violations.length; i += 1) {
            assert.equal(caught.violations[i].path ?? null, exp.violations[i].path);
            assert.equal(caught.violations[i].reason, exp.violations[i].reason);
          }
        }
      } else if (exp.kind === "transport_error") {
        let caught;
        try {
          await invoke();
        } catch (err) {
          caught = err;
        }
        assert.ok(
          caught instanceof AuthgebraTransportError,
          `Expected AuthgebraTransportError, got ${caught}`,
        );
        assert.equal(caught.kind, exp.error);
        assert.equal(caught.commitState ?? null, exp.commit_state);
        if (exp.auto_resent === false) {
          assert.equal(observedRequests, 1);
        }
      } else if (exp.kind === "protocol_error") {
        let caught;
        try {
          await invoke();
        } catch (err) {
          caught = err;
        }
        assert.ok(
          caught instanceof AuthgebraProtocolError,
          `Expected AuthgebraProtocolError, got ${caught}`,
        );
        assert.equal(caught.kind, exp.error);
        assert.equal(caught.status, exp.status);
      } else {
        assert.fail(`Unknown expect.kind: ${exp.kind}`);
      }
    });
  }
});
