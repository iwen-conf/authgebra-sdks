#!/usr/bin/env python3
"""Generate TypeScript models and all 102 OpenAPI operations from sdks/contracts/openapi.json."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
SDK_ROOT = HERE.parent
CONTRACT_PATH = SDK_ROOT.parent / "contracts" / "openapi.json"
MODELS_OUT = SDK_ROOT / "src" / "models.gen.ts"
OPS_OUT = SDK_ROOT / "src" / "operations.gen.ts"

READ_ONLY_POST_OPS = frozenset({
    "check",
    "batch_check",
    "explain",
    "list_authorized_resources",
})

IDENT_RE = re.compile(r"^[A-Za-z_$][A-Za-z0-9_$]*$")


def to_camel(snake: str) -> str:
    parts = snake.split("_")
    return parts[0] + "".join(p.capitalize() for p in parts[1:])


def to_pascal(snake: str) -> str:
    return "".join(p.capitalize() for p in snake.split("_"))


def format_prop_name(name: str) -> str:
    if IDENT_RE.match(name):
        return name
    return json.dumps(name)


def clean_doc(text: str | None) -> str:
    if not text:
        return ""
    return text.replace("*/", "* /").strip()


def format_jsdoc(doc: str, indent: str = "") -> list[str]:
    cleaned = clean_doc(doc)
    if not cleaned:
        return []
    lines = cleaned.splitlines()
    if len(lines) == 1:
        return [f"{indent}/** {lines[0]} */"]
    out = [f"{indent}/**"]
    for line in lines:
        if line:
            out.append(f"{indent} * {line}")
        else:
            out.append(f"{indent} *")
    out.append(f"{indent} */")
    return out


def schema_to_ts(schema: dict[str, Any], schemas: dict[str, Any], indent: str = "") -> str:
    if "$ref" in schema:
        return schema["$ref"].split("/")[-1]

    if "oneOf" in schema:
        branches = schema["oneOf"]
        nullable = False
        rendered: list[str] = []
        for branch in branches:
            if branch.get("type") == "null" and len(branch.keys()) <= 2:
                nullable = True
            else:
                rendered.append(schema_to_ts(branch, schemas, indent))
        if nullable:
            rendered.append("null")
        return " | ".join(rendered) if rendered else "unknown"

    if "enum" in schema:
        return " | ".join(json.dumps(v) for v in schema["enum"])

    raw_type = schema.get("type")
    nullable = False
    if isinstance(raw_type, list):
        non_null = [t for t in raw_type if t != "null"]
        nullable = "null" in raw_type
        primary_type = non_null[0] if len(non_null) == 1 else None
    else:
        primary_type = raw_type

    ts_type: str
    if primary_type == "string":
        ts_type = "string"
    elif primary_type in ("integer", "number"):
        ts_type = "number"
    elif primary_type == "boolean":
        ts_type = "boolean"
    elif primary_type == "null":
        ts_type = "null"
    elif primary_type == "array":
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            inner = schema_to_ts(item_schema, schemas, indent)
            if " | " in inner:
                ts_type = f"({inner})[]"
            else:
                ts_type = f"{inner}[]"
        else:
            ts_type = "JsonValue[]"
    elif primary_type == "object" or "properties" in schema:
        props = schema.get("properties")
        if isinstance(props, dict) and props:
            req = set(schema.get("required", []))
            lines = ["{"]
            inner_indent = indent + "  "
            for pname in sorted(props.keys()):
                pschema = props[pname]
                pdoc = format_jsdoc(pschema.get("description"), inner_indent)
                lines.extend(pdoc)
                opt = "" if pname in req else "?"
                ptype = schema_to_ts(pschema, schemas, inner_indent)
                lines.append(f"{inner_indent}{format_prop_name(pname)}{opt}: {ptype};")
            lines.append(f"{indent}}}")
            ts_type = "\n".join(lines)
        else:
            add_props = schema.get("additionalProperties")
            if isinstance(add_props, dict) and add_props:
                val_type = schema_to_ts(add_props, schemas, indent)
                ts_type = f"Record<string, {val_type}>"
            else:
                ts_type = "Record<string, unknown>"
    else:
        ts_type = "JsonValue"

    if nullable and ts_type != "null":
        if "\n" in ts_type or " | " in ts_type:
            return f"({ts_type}) | null"
        return f"{ts_type} | null"
    return ts_type


def resolve_envelope_data_type(resp_schema_name: str, schemas: dict[str, Any]) -> tuple[str, str]:
    if resp_schema_name == "ApiResponse_Value":
        return "data", "JsonValue"
    if resp_schema_name == "ApiResponse_Vec_PolicyTestCaseDto":
        return "data", "PolicyTestCaseDto[]"
    if resp_schema_name == "ApiResponse_Vec_SessionDto":
        return "data", "SessionDto[]"
    if resp_schema_name == "PagedResponse_Value":
        return "paged", "JsonValue[]"
    if resp_schema_name.startswith("ApiResponse_"):
        inner = resp_schema_name[len("ApiResponse_"):]
        if inner in schemas:
            return "data", inner
        raise ValueError(f"Unmapped ApiResponse inner schema: {resp_schema_name}")
    if resp_schema_name.startswith("PagedResponse_"):
        inner = resp_schema_name[len("PagedResponse_"):]
        if inner in schemas:
            return "paged", f"{inner}[]"
        raise ValueError(f"Unmapped PagedResponse inner schema: {resp_schema_name}")
    return "bare", resp_schema_name


def generate_models(spec: dict[str, Any], digest: str) -> str:
    schemas: dict[str, Any] = spec["components"]["schemas"]
    lines: list[str] = [
        f"// Code generated by tools/generate.py from sdks/contracts/openapi.json (sha256: {digest}). DO NOT EDIT.",
        "",
        "export type JsonValue =",
        "  | null",
        "  | boolean",
        "  | number",
        "  | string",
        "  | JsonValue[]",
        "  | { [key: string]: JsonValue };",
        "",
    ]

    for name in sorted(schemas.keys()):
        schema = schemas[name]
        doc = clean_doc(schema.get("description"))
        pointer_doc = f"{doc}\n\n@see #/components/schemas/{name}" if doc else f"@see #/components/schemas/{name}"
        lines.extend(format_jsdoc(pointer_doc))

        if "enum" in schema:
            variants = " | ".join(json.dumps(v) for v in schema["enum"])
            lines.append(f"export type {name} = {variants};")
            lines.append("")
            continue

        if "oneOf" in schema:
            lines.append(f"export type {name} =")
            for idx, variant in enumerate(schema["oneOf"]):
                rendered = schema_to_ts(variant, schemas, "  ")
                sep = ";" if idx == len(schema["oneOf"]) - 1 else ""
                lines.append(f"  | {rendered}{sep}")
            lines.append("")
            continue

        if name.startswith("ApiResponse_") or name.startswith("PagedResponse_"):
            env_kind, data_type = resolve_envelope_data_type(name, schemas)
            lines.append(f"export interface {name} {{")
            lines.append(f"  data: {data_type};")
            if env_kind == "paged":
                lines.append("  page: Page;")
            lines.append("  meta?: Meta | null;")
            lines.append("}")
            lines.append("")
            continue

        props = schema.get("properties")
        if isinstance(props, dict):
            req = set(schema.get("required", []))
            lines.append(f"export interface {name} {{")
            for pname in sorted(props.keys()):
                pschema = props[pname]
                lines.extend(format_jsdoc(pschema.get("description"), "  "))
                opt = "" if pname in req else "?"
                ptype = schema_to_ts(pschema, schemas, "  ")
                lines.append(f"  {format_prop_name(pname)}{opt}: {ptype};")
            lines.append("}")
            lines.append("")
            continue

        rendered = schema_to_ts(schema, schemas)
        lines.append(f"export type {name} = {rendered};")
        lines.append("")

    return "\n".join(lines)


def collect_operations(spec: dict[str, Any]) -> list[dict[str, Any]]:
    schemas: dict[str, Any] = spec["components"]["schemas"]
    ops: list[dict[str, Any]] = []
    for path, item in spec["paths"].items():
        for method in ("get", "post", "put", "patch", "delete"):
            if method not in item:
                continue
            op = item[method]
            oid: str = op["operationId"]
            http_method = method.upper()
            mutating = http_method not in ("GET", "HEAD") and oid not in READ_ONLY_POST_OPS

            path_params = []
            query_params = []
            req_headers = []
            opt_headers = []
            for p in op.get("parameters", []):
                loc = p["in"]
                pname = p["name"]
                preq = bool(p.get("required", False))
                pschema = p.get("schema", {})
                ptype = schema_to_ts(pschema, schemas)
                pdoc = clean_doc(p.get("description"))
                entry = {"name": pname, "required": preq, "tsType": ptype, "doc": pdoc}
                if loc == "path":
                    path_params.append(entry)
                elif loc == "query":
                    query_params.append(entry)
                elif loc == "header":
                    if preq:
                        req_headers.append(entry)
                    else:
                        opt_headers.append(entry)

            body_type: str | None = None
            if "requestBody" in op:
                rb_schema = op["requestBody"]["content"]["application/json"]["schema"]
                body_type = schema_to_ts(rb_schema, schemas)

            sc = next(k for k in sorted(op["responses"].keys()) if k.startswith("2"))
            resp_schema = op["responses"][sc]["content"]["application/json"]["schema"]
            resp_ref = resp_schema["$ref"].split("/")[-1]
            envelope, data_type = resolve_envelope_data_type(resp_ref, schemas)

            ops.append({
                "operationId": oid,
                "methodName": to_camel(oid),
                "pascalName": to_pascal(oid),
                "method": http_method,
                "path": path,
                "mutating": mutating,
                "envelope": envelope,
                "dataType": data_type,
                "bodyType": body_type,
                "pathParams": path_params,
                "queryParams": query_params,
                "reqHeaders": req_headers,
                "optHeaders": opt_headers,
                "summary": clean_doc(op.get("summary") or op.get("description")),
            })
    ops.sort(key=lambda o: o["operationId"])
    return ops


def generate_operations(spec: dict[str, Any], digest: str) -> str:
    ops = collect_operations(spec)
    schemas = spec["components"]["schemas"]

    # Determine which model types are referenced by operations.gen.ts
    referenced_models: set[str] = set()
    for op in ops:
        for t in [op["dataType"], op["bodyType"]] + [p["tsType"] for p in op["queryParams"]]:
            if not t:
                continue
            for token in re.findall(r"\b[A-Z][A-Za-z0-9_]*\b", t):
                if token in schemas or token == "JsonValue":
                    referenced_models.add(token)

    lines: list[str] = [
        f"// Code generated by tools/generate.py from sdks/contracts/openapi.json (sha256: {digest}). DO NOT EDIT.",
        "",
        "import type {",
    ]
    for m in sorted(referenced_models):
        lines.append(f"  {m},")
    lines.extend([
        '} from "./models.gen.js";',
        'import type { AuthgebraTransport } from "./transport.js";',
        "import type {",
        "  AuthgebraResult,",
        "  OperationSpec,",
        "  QueryParamValue,",
        "  RequestOptions,",
        '} from "./types.js";',
        "",
        "export type OperationId =",
    ])
    for idx, op in enumerate(ops):
        sep = ";" if idx == len(ops) - 1 else ""
        lines.append(f'  | {json.dumps(op["operationId"])}{sep}')

    lines.extend([
        "",
        "export const OPENAPI_OPERATION_IDS: readonly OperationId[] = [",
    ])
    for op in ops:
        lines.append(f'  {json.dumps(op["operationId"])},')
    lines.extend([
        "];",
        "",
        "export const OPERATIONS: Readonly<Record<OperationId, OperationSpec>> = {",
    ])
    for op in ops:
        oid = op["operationId"]
        extra = ""
        if oid == "check":
            extra = ", validateDecision: true"
        elif oid == "publish_policy":
            extra = ', validateC2Checksum: "direct"'
        elif oid == "impact_preview":
            extra = ', validateC2Checksum: "baseline"'
        lines.append(
            f'  {json.dumps(oid)}: {{ operationId: {json.dumps(oid)}, methodName: {json.dumps(op["methodName"])}, '
            f'method: {json.dumps(op["method"])}, path: {json.dumps(op["path"])}, '
            f'mutating: {"true" if op["mutating"] else "false"}, envelope: {json.dumps(op["envelope"])}{extra} }},'
        )
    lines.extend([
        "};",
        "",
    ])

    # Generate parameter interfaces for operations that need a params object
    param_interfaces: dict[str, tuple[str, bool]] = {}
    for op in ops:
        oid = op["operationId"]
        has_path = len(op["pathParams"]) > 0
        has_query = len(op["queryParams"]) > 0
        req_if_match = any(h["name"] == "If-Match" for h in op["reqHeaders"])
        req_idem = any(h["name"] == "Idempotency-Key" for h in op["reqHeaders"])
        opt_idem = any(h["name"] == "Idempotency-Key" for h in op["optHeaders"])
        has_body = op["bodyType"] is not None

        if has_path or has_query or req_if_match:
            iface_name = f'{op["pascalName"]}Params'
            any_required = has_path or req_if_match or req_idem or has_body or any(q["required"] for q in op["queryParams"])
            param_interfaces[oid] = (iface_name, any_required)

            lines.append(f"export interface {iface_name} {{")
            for p in op["pathParams"]:
                lines.extend(format_jsdoc(p["doc"], "  "))
                lines.append(f'  {format_prop_name(p["name"])}: string;')
            for q in op["queryParams"]:
                lines.extend(format_jsdoc(q["doc"], "  "))
                opt = "" if q["required"] else "?"
                lines.append(f'  {format_prop_name(q["name"])}{opt}: {q["tsType"]};')
            if req_if_match:
                lines.append("  /** Optimistic concurrency ETag sent in the `If-Match` header. */")
                lines.append("  ifMatch: string;")
            if req_idem:
                lines.append("  /** Idempotency key sent in the `Idempotency-Key` header. */")
                lines.append("  idempotencyKey: string;")
            elif opt_idem:
                lines.append("  /** Optional idempotency key sent in the `Idempotency-Key` header. */")
                lines.append("  idempotencyKey?: string;")
            if has_body:
                lines.append(f'  body: {op["bodyType"]};')
            lines.append("}")
            lines.append("")

    # Generate abstract base class containing all 102 strongly typed operation methods
    lines.extend([
        "export abstract class AuthgebraOperationsBase {",
        "  protected abstract readonly transport: AuthgebraTransport;",
        "",
    ])

    for op in ops:
        oid = op["operationId"]
        mname = op["methodName"]
        data_type = op["dataType"]
        body_type = op["bodyType"]
        req_idem = any(h["name"] == "Idempotency-Key" for h in op["reqHeaders"])
        req_if_match = any(h["name"] == "If-Match" for h in op["reqHeaders"])
        opt_idem = any(h["name"] == "Idempotency-Key" for h in op["optHeaders"])

        doc = f'{op["method"]} {op["path"]} (`operationId: {oid}`)'
        if op["summary"]:
            doc = f'{op["summary"]}\n\n{doc}'
        lines.extend(format_jsdoc(doc, "  "))

        if oid in param_interfaces:
            iface_name, any_required = param_interfaces[oid]
            param_sig = f"params: {iface_name}" if any_required else f"params?: {iface_name}"
            lines.append(
                f"  {mname}({param_sig}, options?: RequestOptions): Promise<AuthgebraResult<{data_type}>> {{"
            )
            call_parts: list[str] = []
            if op["pathParams"]:
                pp_entries = ", ".join(f'{format_prop_name(p["name"])}: params.{p["name"]}' for p in op["pathParams"])
                call_parts.append(f"      pathParams: {{ {pp_entries} }},")
            if op["queryParams"]:
                lines.append("    const query: Record<string, QueryParamValue> = {};")
                lines.append("    if (params !== undefined) {")
                for q in op["queryParams"]:
                    qn = q["name"]
                    lines.append(f'      if (params.{qn} !== undefined) query[{json.dumps(qn)}] = params.{qn};')
                lines.append("    }")
                call_parts.append("      query,")
            if req_if_match or req_idem or opt_idem:
                lines.append("    const opHeaders: Record<string, string | undefined> = {};")
                if req_if_match:
                    lines.append('    opHeaders["If-Match"] = params.ifMatch;')
                if req_idem:
                    lines.append('    opHeaders["Idempotency-Key"] = params.idempotencyKey;')
                elif opt_idem:
                    if any_required:
                        lines.append('    if (params.idempotencyKey !== undefined) opHeaders["Idempotency-Key"] = params.idempotencyKey;')
                    else:
                        lines.append('    if (params?.idempotencyKey !== undefined) opHeaders["Idempotency-Key"] = params.idempotencyKey;')
                call_parts.append("      headers: opHeaders,")
            if body_type is not None:
                call_parts.append("      body: params.body,")
            call_parts.append("      options,")
            lines.append(f'    return this.transport.execute<{data_type}>(OPERATIONS[{json.dumps(oid)}], {{')
            lines.extend(call_parts)
            lines.append("    });")
            lines.append("  }")
            lines.append("")
        elif body_type is not None:
            if req_idem:
                lines.append(
                    f"  {mname}(body: {body_type}, options: RequestOptions & {{ readonly idempotencyKey: string }}): Promise<AuthgebraResult<{data_type}>> {{"
                )
            else:
                lines.append(
                    f"  {mname}(body: {body_type}, options?: RequestOptions): Promise<AuthgebraResult<{data_type}>> {{"
                )
            lines.append(
                f'    return this.transport.execute<{data_type}>(OPERATIONS[{json.dumps(oid)}], {{ body, options }});'
            )
            lines.append("  }")
            lines.append("")
        else:
            lines.append(
                f"  {mname}(options?: RequestOptions): Promise<AuthgebraResult<{data_type}>> {{"
            )
            lines.append(
                f'    return this.transport.execute<{data_type}>(OPERATIONS[{json.dumps(oid)}], {{ options }});'
            )
            lines.append("  }")
            lines.append("")

    lines.append("}")
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="Verify generated files are up to date")
    args = parser.parse_args()

    raw = CONTRACT_PATH.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    spec = json.loads(raw.decode("utf-8"))

    models_code = generate_models(spec, digest)
    ops_code = generate_operations(spec, digest)

    if args.check:
        mismatches = []
        for path, expected in ((MODELS_OUT, models_code), (OPS_OUT, ops_code)):
            if not path.exists() or path.read_text("utf-8") != expected:
                mismatches.append(str(path))
        if mismatches:
            print("Generated TypeScript files out of date:", ", ".join(mismatches), file=sys.stderr)
            return 1
        print(f"OK: TypeScript SDK generated files match {CONTRACT_PATH.name} ({digest[:12]})")
        return 0

    MODELS_OUT.parent.mkdir(parents=True, exist_ok=True)
    MODELS_OUT.write_text(models_code, encoding="utf-8")
    OPS_OUT.write_text(ops_code, encoding="utf-8")
    print(f"Generated {MODELS_OUT.name} and {OPS_OUT.name} from {CONTRACT_PATH.name} ({digest[:12]})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
