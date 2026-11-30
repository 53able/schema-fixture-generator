import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { bulletList, errorMessage, UsageError } from "./errors.mts";
import { isSchemaNode, resolvePointer, walkSchema } from "./generate-core.mts";
import type { SchemaNode, Target } from "./types.mts";

const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

/** A parsed OpenAPI document; read defensively like any SchemaNode. */
type OpenApiDocument = SchemaNode;

/** Exactly one of `schema` or `operation` selects the target. */
export interface OpenApiSelection {
  /** Name under components.schemas. */
  schema?: string | undefined;
  /** e.g. "GET /pets/{id}". */
  operation?: string | undefined;
  /** Use the operation's request body instead of a response. */
  request?: boolean | undefined;
  /** Response status code; defaults to the first 2xx. */
  response?: string | undefined;
  contentType?: string | undefined;
}

/** @param file OpenAPI 3.0 / 3.1 document (YAML or JSON) */
export function listOpenApiTargets(file: string): { schemas: string[]; operations: string[] } {
  const document = readDocument(file);
  return { schemas: Object.keys(document.components?.schemas ?? {}), operations: describeOperations(document) };
}

/** Pick a schema out of an OpenAPI document and make it self-contained for jsf / ajv. */
export function loadOpenApiTarget(file: string, { schema: schemaName, operation, request, response, contentType }: OpenApiSelection): Target {
  const document = readDocument(file);
  const componentSchemas: Record<string, SchemaNode> = document.components?.schemas ?? {};

  let selected: SchemaNode;
  if (schemaName !== undefined) {
    if (!(schemaName in componentSchemas)) {
      throw new UsageError(`Schema "${schemaName}" is not in components.schemas. Available:\n${bulletList(Object.keys(componentSchemas))}`);
    }
    selected = { $ref: `#/components/schemas/${escapePointerSegment(schemaName)}` };
  } else if (operation !== undefined) {
    selected = selectOperationSchema(document, { operation, request, response, contentType });
  } else {
    throw new UsageError("Specify --schema <name> or --operation \"<METHOD> <path>\". Use --list to see what the document offers.");
  }

  const target = structuredClone(selected);
  const schemas = structuredClone(componentSchemas);
  const direction = operation === undefined ? undefined : request ? "request" : "response";
  const isOpenApi30 = String(document.openapi).startsWith("3.0");
  for (const schema of [target, ...Object.values(schemas)]) {
    walkSchema(schema, (node) => {
      rejectExternalRef(node);
      if (isOpenApi30) normalizeOpenApi30Node(node);
      if (direction !== undefined) dropDirectionalProperties(node, direction);
    });
  }
  // Keep the components tree beside the selected schema so "#/components/..." refs still resolve.
  // Attached after normalization, which may rewrite the target node wholesale.
  return { schema: { ...target, components: { schemas } } };
}

function readDocument(file: string): OpenApiDocument {
  const path = resolve(file);
  if (!existsSync(path)) throw new UsageError(`OpenAPI document not found: ${path}`);
  let document: unknown;
  try {
    document = parseYaml(readFileSync(path, "utf8"));
  } catch (error) {
    throw new UsageError(`Cannot parse ${path}: ${errorMessage(error)}`);
  }
  if (!isSchemaNode(document)) throw new UsageError(`${path} is not an OpenAPI document.`);
  if (document.swagger !== undefined) {
    throw new UsageError("Swagger 2.0 is not supported. Convert the document to OpenAPI 3 first (e.g. `npx swagger2openapi@7.0.8 old.yaml -o openapi.yaml`).");
  }
  if (typeof document.openapi !== "string" || !document.openapi.startsWith("3.")) {
    throw new UsageError(`${path} has no "openapi: 3.x" version field.`);
  }
  return document;
}

function selectOperationSchema(
  document: OpenApiDocument,
  { operation, request, response, contentType }: OpenApiSelection & { operation: string },
): SchemaNode {
  const [, verb = "", path = ""] = /^\s*([A-Za-z]+)\s+(\S+)\s*$/.exec(operation) ?? [];
  const method = verb.toLowerCase();
  const definition: SchemaNode | undefined = HTTP_METHODS.includes(method) ? document.paths?.[path]?.[method] : undefined;
  if (definition === undefined) {
    throw new UsageError(`Operation "${operation}" not found. Available:\n${bulletList(describeOperations(document))}`);
  }

  let body: SchemaNode;
  let label: string;
  if (request) {
    label = "request body";
    if (definition.requestBody === undefined) throw new UsageError(`${operation} has no request body.`);
    body = deref(document, definition.requestBody);
  } else {
    const statuses = Object.keys(definition.responses ?? {});
    const status = response ?? statuses.find((code) => /^2/.test(code)) ?? statuses[0];
    label = `response ${status}`;
    if (status === undefined || !(status in (definition.responses ?? {}))) {
      throw new UsageError(`${operation} has no response "${status}". Available: ${statuses.join(", ") || "(none)"}`);
    }
    body = deref(document, definition.responses[status]);
  }

  const content: Record<string, SchemaNode> = body.content ?? {};
  const types = Object.keys(content);
  const type = contentType ?? (types.includes("application/json") ? "application/json" : types.find((t) => t.includes("json")) ?? types[0]);
  const schema: unknown = type === undefined ? undefined : content[type]?.schema;
  if (!isSchemaNode(schema)) {
    throw new UsageError(`${operation} ${label} has no schema for ${type ?? "any content type"}. Content types: ${types.join(", ") || "(none)"}`);
  }
  return schema;
}

function deref(document: OpenApiDocument, node: unknown): SchemaNode {
  if (!isSchemaNode(node)) throw new UsageError("Expected an object in the OpenAPI document where a request body or response is defined.");
  if (typeof node.$ref !== "string") return node;
  rejectExternalRef(node);
  const resolved = resolvePointer(document, node.$ref);
  if (resolved === undefined) throw new UsageError(`Unresolved $ref: ${node.$ref}`);
  return deref(document, resolved);
}

function describeOperations(document: OpenApiDocument): string[] {
  const lines: string[] = [];
  for (const [path, item] of Object.entries<SchemaNode | null>(document.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const definition = item?.[method];
      if (definition === undefined) continue;
      const parts = [`${method.toUpperCase()} ${path}`];
      if (definition.requestBody !== undefined) parts.push("[request]");
      const statuses = Object.keys(definition.responses ?? {});
      if (statuses.length > 0) parts.push(`[responses: ${statuses.join(", ")}]`);
      lines.push(parts.join(" "));
    }
  }
  return lines;
}

function rejectExternalRef(node: SchemaNode): void {
  if (typeof node.$ref === "string" && !node.$ref.startsWith("#")) {
    throw new UsageError(
      `External $ref "${node.$ref}" is not supported. Bundle the document into one file first (e.g. \`npx @redocly/cli@2.85.0 bundle openapi.yaml -o bundled.yaml\`).`,
    );
  }
}

/** Rewrite the OpenAPI 3.0 schema dialect (a draft-04 derivative) into JSON Schema 2020-12. */
function normalizeOpenApi30Node(node: SchemaNode): void {
  for (const [bound, exclusive] of [["minimum", "exclusiveMinimum"], ["maximum", "exclusiveMaximum"]] as const) {
    if (node[exclusive] === true && typeof node[bound] === "number") {
      node[exclusive] = node[bound];
      delete node[bound];
    } else if (typeof node[exclusive] === "boolean") {
      delete node[exclusive];
    }
  }
  if ("example" in node) {
    node.examples ??= [node.example];
    delete node.example;
  }
  if (node.nullable === true) {
    if (typeof node.type === "string") {
      node.type = [node.type, "null"];
      if (Array.isArray(node.enum) && !node.enum.includes(null)) node.enum = [...node.enum, null];
    } else {
      // No own `type` (a $ref or composition): null has to be offered as an alternative branch.
      const { nullable, ...original } = node;
      for (const key of Object.keys(node)) delete node[key];
      node.anyOf = [original, { type: "null" }];
    }
  }
  delete node.nullable;
}

/** readOnly properties never appear in requests, writeOnly ones never in responses. */
function dropDirectionalProperties(node: SchemaNode, direction: "request" | "response"): void {
  const flag = direction === "request" ? "readOnly" : "writeOnly";
  if (!isSchemaNode(node.properties)) return;
  for (const [name, property] of Object.entries(node.properties)) {
    if (property?.[flag] !== true) continue;
    delete node.properties[name];
    if (Array.isArray(node.required)) node.required = node.required.filter((required: unknown) => required !== name);
  }
}

function escapePointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}
