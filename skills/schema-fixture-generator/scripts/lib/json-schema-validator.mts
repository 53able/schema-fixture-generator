import { Ajv, type ValidateFunction } from "ajv";
import { Ajv2019 } from "ajv/dist/2019.js";
import { Ajv2020 } from "ajv/dist/2020.js";
import ajvFormats from "ajv-formats";
import { errorMessage, UsageError } from "./errors.mts";
import type { PathSegment, SchemaNode, Validate } from "./types.mts";

// ajv-formats is CommonJS; under Node's ESM interop the plugin function sits on `.default`.
const addFormats = ajvFormats.default;
const AJV_OPTIONS = { strict: false, allErrors: true, logger: false } as const;

/** Compiles with the ajv build matching the schema's `$schema`; 2020-12 when absent. */
function compile(schema: SchemaNode): ValidateFunction {
  const dialect: unknown = schema.$schema;
  if (typeof dialect !== "string" || dialect.includes("2020-12")) return addFormats(new Ajv2020(AJV_OPTIONS)).compile(schema);
  if (dialect.includes("2019-09")) return addFormats(new Ajv2019(AJV_OPTIONS)).compile(schema);
  if (/draft-0[67]/.test(dialect)) {
    // The default build only knows the draft-07 metaschema; draft-06 keywords are a subset of it.
    const { $schema, ...withoutDialect } = schema;
    return addFormats(new Ajv(AJV_OPTIONS)).compile(withoutDialect);
  }
  throw new UsageError(`Unsupported JSON Schema dialect "${dialect}". Supported: draft-06, draft-07, 2019-09, 2020-12.`);
}

/** Build a `Validate` backed by ajv. */
export function createJsonSchemaValidator(schema: SchemaNode): Validate {
  let check: ValidateFunction;
  try {
    check = compile(schema);
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(`Schema cannot be compiled for validation: ${errorMessage(error)}`);
  }
  return async (value) => {
    if (check(value)) return [];
    return (check.errors ?? []).map((error) => {
      const path: PathSegment[] = error.instancePath === "" ? [] : error.instancePath.slice(1).split("/").map(unescapeSegment);
      // Point at the offending property itself so pruning removes it rather than its parent.
      if (error.keyword === "additionalProperties" || error.keyword === "unevaluatedProperties") {
        path.push(error.params.additionalProperty ?? error.params.unevaluatedProperty);
      }
      return { path, message: error.message ?? error.keyword };
    });
  };
}

function unescapeSegment(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}
