import type { GenerateOptions } from "json-schema-faker";

/**
 * A JSON Schema node. Schemas come from user files in several dialects, so keywords are read
 * defensively at each use rather than modelled as a closed type.
 */
export type SchemaNode = Record<string, any>;

export type PathSegment = string | number;

export interface Violation {
  /** Location of the offending value inside the generated data; empty for the root. */
  path: PathSegment[];
  message: string;
}

/** Returns the violations of `value` against the source schema; empty when valid. */
export type Validate = (value: unknown) => Promise<Violation[]>;

/** What a source adapter (Zod / OpenAPI / JSON Schema) hands to the generator. */
export interface Target {
  schema: SchemaNode;
  /** Source-specific validation; JSON Schema validation of `schema` is used when absent. */
  validate?: Validate;
  jsfOptions?: GenerateOptions;
  warnings?: string[];
}
