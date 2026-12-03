import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AuthgebraClient,
  KNOWN_ERROR_CODES,
  OPENAPI_OPERATION_IDS,
  OPERATIONS,
} from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const sdkRoot = resolve(here, "..");
const openapiPath = resolve(sdkRoot, "../contracts/openapi.json");
const spec = JSON.parse(readFileSync(openapiPath, "utf-8"));

function toCamel(snake) {
  const parts = snake.split("_");
  return parts[0] + parts.slice(1).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
}

describe("OpenAPI contract parity (102/102 operations)", () => {
  it("covers 100% of all 102 OpenAPI operationIds with matching HTTP method and path", () => {
    const expectedOps = new Map();
    for (const [path, pathItem] of Object.entries(spec.paths)) {
      for (const method of ["get", "post", "put", "patch", "delete"]) {
        if (pathItem[method]) {
          const op = pathItem[method];
          expectedOps.set(op.operationId, {
            method: method.toUpperCase(),
            path,
          });
        }
      }
    }

    assert.equal(expectedOps.size, 102, "OpenAPI contract should define 102 operations");
    assert.equal(OPENAPI_OPERATION_IDS.length, 102, "SDK should export 102 operationIds");
    assert.equal(
      new Set(OPENAPI_OPERATION_IDS).size,
      102,
      "SDK operationIds must be unique",
    );

    const client = new AuthgebraClient({ baseUrl: "https://authgebra.example.test" });

    for (const [opId, expected] of expectedOps.entries()) {
      const entry = OPERATIONS[opId];
      assert.ok(entry, `Missing OPERATIONS entry for operationId "${opId}"`);
      assert.equal(entry.operationId, opId);
      assert.equal(entry.method, expected.method, `Method mismatch for "${opId}"`);
      assert.equal(entry.path, expected.path, `Path mismatch for "${opId}"`);

      const expectedMethodName = toCamel(opId);
      assert.equal(entry.methodName, expectedMethodName);
      assert.equal(
        typeof client[expectedMethodName],
        "function",
        `AuthgebraClient must expose method "${expectedMethodName}" for operationId "${opId}"`,
      );
    }

    assert.equal(typeof client.listEntities, "function");
    assert.equal(typeof client.iterateAuthorizedResources, "function");
  });

  it("matches all ApiErrorCode enum values in openapi.json", () => {
    const schemaCodes = spec.components.schemas.ApiErrorCode.enum;
    assert.deepEqual([...KNOWN_ERROR_CODES].sort(), [...schemaCodes].sort());
  });

  it("contains zero TypeScript 'as ' type assertions in src/", () => {
    const srcDir = resolve(sdkRoot, "src");
    const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));
    assert.ok(files.length > 0);
    const hits = [];
    for (const file of files) {
      const text = readFileSync(resolve(srcDir, file), "utf-8");
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        if (/\bas\s+/.test(lines[i])) {
          hits.push(`${file}:${i + 1}: ${lines[i].trim()}`);
        }
      }
    }
    assert.deepEqual(hits, [], `Found forbidden 'as ' assertions in src/: ${hits.join("; ")}`);
  });
});
