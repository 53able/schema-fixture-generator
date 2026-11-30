import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bulletList, errorMessage, UsageError } from "./errors.mts";
import type { PathSegment, SchemaNode, Target } from "./types.mts";

/** The parts of a Zod 4 schema this module relies on. Zod itself is resolved from the user's project. */
interface ZodSchema {
  _zod: { def: { type: string } };
  safeParseAsync(value: unknown): Promise<{ success: true } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }>;
}

interface ToJSONSchemaOptions {
  io: "input" | "output";
  unrepresentable: "any" | "throw";
  override(context: { zodSchema: ZodSchema; jsonSchema: SchemaNode; path: PathSegment[] }): void;
}
type ToJSONSchema = (schema: ZodSchema, options: ToJSONSchemaOptions) => SchemaNode;

const TS_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);
const ZOD_KIND = "x-zod-kind";

/** Zod types with no JSON representation that are mapped to a JSON type and revived before validation. */
const REVIVABLE: Record<string, { schema: SchemaNode; revive(value: unknown): unknown }> = {
  date: { schema: { type: "string", format: "date-time" }, revive: (value) => new Date(String(value)) },
  bigint: { schema: { type: "integer" }, revive: (value) => BigInt(Math.trunc(Number(value))) },
};
/** Zod types `toJSONSchema` can only emit as `{}`; reported instead of silently faked. */
const UNREPRESENTABLE = new Set(["symbol", "undefined", "void", "map", "set", "nan", "custom", "function", "promise"]);

/** @param spec `<file>` or `<file>#<exportName>` */
export async function listZodExports(spec: string): Promise<{ names: string[] }> {
  const { file } = parseSpec(spec);
  return { names: Object.keys(collectSchemas(await importModule(file), file)) };
}

/**
 * Load a Zod schema and convert it for generation.
 * @param spec `<file>` or `<file>#<exportName>`
 */
export async function loadZodTarget(spec: string): Promise<Target> {
  const { file, exportName } = parseSpec(spec);
  const schemas = collectSchemas(await importModule(file), file);
  const names = Object.keys(schemas);
  const name = exportName ?? (names.length === 1 ? names[0] : undefined);
  if (name === undefined) {
    throw new UsageError(`${file} exports several Zod schemas. Pick one with "<file>#<name>":\n${bulletList(names)}`);
  }
  const zodSchema = schemas[name];
  if (zodSchema === undefined) {
    throw new UsageError(`"${name}" is not a Zod schema exported from ${file}. Available:\n${bulletList(names)}`);
  }

  const warnings: string[] = [];
  const schema = resolveToJSONSchema(file)(zodSchema, {
    io: "input",
    unrepresentable: "any",
    override: ({ zodSchema: node, jsonSchema, path }) => {
      const kind = node._zod.def.type;
      const revivable = REVIVABLE[kind];
      if (revivable !== undefined) {
        Object.assign(jsonSchema, revivable.schema, { [ZOD_KIND]: kind });
      } else if (UNREPRESENTABLE.has(kind)) {
        warnings.push(`z.${kind}() at /${path.join("/")} has no JSON representation; its value is arbitrary and will likely fail validation.`);
      }
    },
  });

  return {
    schema,
    warnings,
    jsfOptions: {
      // Hand Zod real Date / BigInt values; they serialize back to JSON on output.
      outputTransform: (value, node) => {
        const revivable = REVIVABLE[(node as SchemaNode | undefined)?.[ZOD_KIND]];
        return revivable !== undefined && value !== null && value !== undefined ? revivable.revive(value) : value;
      },
    },
    validate: async (value) => {
      const result = await zodSchema.safeParseAsync(value);
      if (result.success) return [];
      return result.error.issues.map((issue) => ({
        path: issue.path.map((segment) => (typeof segment === "number" ? segment : String(segment))),
        message: issue.message,
      }));
    },
  };
}

function parseSpec(spec: string): { file: string; exportName: string | undefined } {
  const hash = spec.lastIndexOf("#");
  const file = resolve(hash === -1 ? spec : spec.slice(0, hash));
  const exportName = hash === -1 ? undefined : spec.slice(hash + 1);
  if (!existsSync(file)) throw new UsageError(`Schema file not found: ${file}`);
  return { file, exportName };
}

async function importModule(file: string): Promise<Record<string, unknown>> {
  const url = pathToFileURL(file).href;
  try {
    if (TS_EXTENSIONS.has(extname(file))) {
      // tsx rather than Node's own type stripping: user projects rely on tsconfig paths and extensionless imports.
      const { tsImport } = await import("tsx/esm/api");
      return await tsImport(url, import.meta.url);
    }
    return await import(url);
  } catch (error) {
    throw new UsageError(
      `Failed to import ${file}: ${errorMessage(error)}\n` +
        "The file is executed to read its exports. If it needs env vars, a database, or unresolved path aliases, " +
        "copy the schema definitions into a standalone file and point at that instead.",
    );
  }
}

function collectSchemas(module: Record<string, unknown>, file: string): Record<string, ZodSchema> {
  const exports = { ...module };
  // CommonJS modules loaded through ESM expose their exports under `default`, including their own `default`.
  const wrapped = exports.default;
  if (wrapped !== null && typeof wrapped === "object" && !isZodSchema(wrapped)) {
    delete exports.default;
    Object.assign(exports, wrapped);
  }
  const legacy: string[] = [];
  const schemas: Record<string, ZodSchema> = {};
  for (const [name, value] of Object.entries(exports)) {
    if (isZodSchema(value)) schemas[name] = value;
    else if (isZod3Schema(value)) legacy.push(name);
  }
  if (Object.keys(schemas).length > 0) return schemas;
  if (legacy.length > 0) {
    throw new UsageError(
      `Only Zod 3 schemas were found (${legacy.join(", ")}); they cannot be converted to JSON Schema here. ` +
        'Upgrade to Zod 4 (or import from "zod/v4" on zod >= 3.25), or write the JSON Schema by hand and use the json-schema subcommand.',
    );
  }
  throw new UsageError(`No Zod 4 schema is exported from ${file}.`);
}

function isZodSchema(value: unknown): value is ZodSchema {
  return value !== null && typeof value === "object" && "_zod" in value;
}

function isZod3Schema(value: unknown): boolean {
  return value !== null && typeof value === "object" && "_def" in value && "safeParse" in value;
}

/**
 * Use the zod installed next to the schema file: its converter matches the schema's internals,
 * which a copy bundled with this skill would not across versions.
 */
function resolveToJSONSchema(file: string): ToJSONSchema {
  const require = createRequire(file);
  for (const entry of ["zod", "zod/v4"]) {
    try {
      const zod = require(entry);
      const toJSONSchema: unknown = zod.toJSONSchema ?? zod.z?.toJSONSchema;
      if (typeof toJSONSchema === "function") return toJSONSchema as ToJSONSchema;
    } catch {
      // try the next entry point
    }
  }
  throw new UsageError(`Could not find a zod with toJSONSchema() (zod >= 3.25) resolvable from ${file}.`);
}
