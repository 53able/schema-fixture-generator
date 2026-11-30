import { generate, type GenerateOptions } from "json-schema-faker";
import { GenerationError, UsageError } from "./errors.mts";
import type { PathSegment, SchemaNode, Validate, Violation } from "./types.mts";

const MAX_PRUNE_ROUNDS = 5;
const MAX_REPORTED_ERRORS = 5;

export interface GenerateValidArgs {
  /** JSON Schema handed to jsf. */
  schema: SchemaNode;
  validate: Validate;
  count: number;
  seed: number;
  /** Attempts per item. */
  maxRetries: number;
  jsfOptions?: GenerateOptions;
  /** Reseeded per attempt; jsf's own seed does not reach faker. */
  faker?: { seed(seed: number): unknown };
}

/**
 * Generate `count` values that pass `validate`.
 *
 * jsf does not guarantee validity (recursion limits yield nulls, and constraints such as Zod
 * refinements never reach the JSON Schema), so every value is validated. A failing value is
 * first pruned at the reported error paths, then regenerated with the next seed.
 */
export async function generateValid({ schema, validate, count, seed, maxRetries, jsfOptions = {}, faker }: GenerateValidArgs): Promise<unknown[]> {
  const items: unknown[] = [];
  let attempts = 0;
  for (let i = 0; i < count; i++) {
    let lastErrors: Violation[] = [];
    let accepted = false;
    for (let attempt = 0; attempt < maxRetries && !accepted; attempt++) {
      const attemptSeed = scrambleSeed(seed, attempts++);
      faker?.seed(attemptSeed);
      const value = await generate(schema, { ...jsfOptions, seed: attemptSeed });
      lastErrors = await validateWithPruning(value, validate);
      if (lastErrors.length === 0) {
        items.push(value);
        accepted = true;
      }
    }
    if (!accepted) {
      const shown = lastErrors.slice(0, MAX_REPORTED_ERRORS).map((e) => `  - ${formatPath(e.path)}: ${e.message}`);
      const more = lastErrors.length > shown.length ? [`  ... and ${lastErrors.length - shown.length} more`] : [];
      throw new GenerationError(
        [`No valid value for item ${i + 1} of ${count} after ${maxRetries} attempts. Last validation errors:`, ...shown, ...more].join("\n"),
      );
    }
  }
  return items;
}

/**
 * Derive the seed of the n-th attempt. jsf's PRNG gives correlated first draws for consecutive
 * seeds (the same oneOf branch many times in a row), so the sequence is hashed (murmur3 finalizer).
 */
function scrambleSeed(seed: number, n: number): number {
  let h = (seed + Math.imul(n + 1, 0x9e3779b9)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

async function validateWithPruning(value: unknown, validate: Validate): Promise<Violation[]> {
  let errors = await validate(value);
  for (let round = 0; round < MAX_PRUNE_ROUNDS && errors.length > 0; round++) {
    if (!pruneAt(value, errors.map((e) => e.path))) break;
    errors = await validate(value);
  }
  return errors;
}

/**
 * Delete the array elements / object properties at the given paths, in place.
 * Only removes data; if a removal breaks `required` or `minItems`, revalidation rejects the value.
 * @returns whether anything was removed
 */
function pruneAt(root: unknown, paths: PathSegment[][]): boolean {
  const removals = new Map<Container, Set<PathSegment>>();
  for (const path of paths) {
    const key = path.at(-1);
    if (key === undefined) continue;
    const parent = path.slice(0, -1).reduce<unknown>((node, segment) => (isContainer(node) ? node[segment] : undefined), root);
    if (!isContainer(parent) || !(key in parent)) continue;
    const keys = removals.get(parent) ?? new Set();
    keys.add(key);
    removals.set(parent, keys);
  }
  for (const [parent, keys] of removals) {
    if (Array.isArray(parent)) {
      // Highest index first so earlier removals do not shift later ones.
      for (const index of [...keys].map(Number).sort((a, b) => b - a)) parent.splice(index, 1);
    } else {
      for (const key of keys) delete parent[key];
    }
  }
  return removals.size > 0;
}

type Container = Record<PathSegment, unknown>;

function isContainer(value: unknown): value is Container {
  return value !== null && typeof value === "object";
}

function formatPath(path: PathSegment[]): string {
  return path.length === 0 ? "(root)" : `/${path.join("/")}`;
}

/**
 * Merge schema fragments into `schema` at the given JSON Pointers, in place.
 * @param overlay JSON Pointer -> fragment to shallow-merge
 */
export function applyOverlay(schema: SchemaNode, overlay: Record<string, unknown>): void {
  for (const [pointer, fragment] of Object.entries(overlay)) {
    const target = resolvePointer(schema, pointer);
    if (!isSchemaNode(target)) {
      throw new UsageError(`Overlay pointer "${pointer}" does not point to a schema object. Use --print-schema to see the schema.`);
    }
    Object.assign(target, fragment);
  }
}

export function resolvePointer(document: unknown, pointer: string): unknown {
  if (pointer === "" || pointer === "#") return document;
  const normalized = pointer.startsWith("#") ? pointer.slice(1) : pointer;
  if (!normalized.startsWith("/")) return undefined;
  return normalized
    .slice(1)
    .split("/")
    .map((segment) => decodeURIComponent(segment).replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce<unknown>((node, key) => (isContainer(node) ? node[key] : undefined), document);
}

/** Visit `node` and every subschema reachable through JSON Schema keywords. */
export function walkSchema(node: unknown, visit: (node: SchemaNode) => void): void {
  if (!isSchemaNode(node)) return;
  visit(node);
  for (const key of ["items", "additionalProperties", "not", "if", "then", "else", "contains", "propertyNames", "unevaluatedProperties"]) {
    walkSchema(node[key], visit);
  }
  for (const key of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
    if (Array.isArray(node[key])) node[key].forEach((child: unknown) => walkSchema(child, visit));
  }
  for (const key of ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]) {
    const map: unknown = node[key];
    if (isSchemaNode(map)) Object.values(map).forEach((child) => walkSchema(child, visit));
  }
}

export function isSchemaNode(value: unknown): value is SchemaNode {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
