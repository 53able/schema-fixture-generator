#!/usr/bin/env node
// Generate fake test data from a Zod schema, an OpenAPI document, or a JSON Schema.
// Run with --help for usage. Exit codes: 0 ok, 1 no valid data could be generated, 2 usage / input error.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { GenerateOptions } from "json-schema-faker";
import { errorMessage, GenerationError, UsageError } from "./lib/errors.mts";
import type { SchemaNode, Target } from "./lib/types.mts";

const HERE = dirname(fileURLToPath(import.meta.url));

const USAGE = `Usage:
  generate.mts zod <file>[#<export>] [options]
  generate.mts openapi <file> (--schema <name> | --operation "<METHOD> <path>" [--request | --response <status>]) [options]
  generate.mts json-schema <file> [options]
  generate.mts <zod|openapi> <file> --list

Options:
  -c, --count <n>        Emit a JSON array of n items (default: a single value)
      --seed <n>         Random seed; same input + seed gives the same output (default: 1)
  -o, --output <file>    Write the JSON to a file instead of stdout
      --all-optionals    Always include optional properties
      --optionals <0-1>  Probability of including an optional property (default: 0.5)
      --min-items <n>    Override minItems for arrays
      --max-items <n>    Override maxItems for arrays
      --use-examples     Prefer the schema's example values
      --use-defaults     Prefer the schema's default values
      --overlay <file>   JSON object of {"<JSON Pointer>": {schema fragment}} merged into the schema,
                         e.g. {"/properties/name": {"faker": "person.fullName"}}
      --locale <code>    @faker-js/faker locale for "faker" keywords, e.g. ja (default: en)
      --max-retries <n>  Attempts per item before giving up (default: 20)
      --print-schema     Print the JSON Schema that would be used and exit (overlay pointers refer to it)
      --list             List the selectable Zod exports / OpenAPI schemas and operations and exit
      --no-pretty        Compact JSON
  -h, --help             Show this help

OpenAPI only:
      --schema <name>          A schema under components.schemas
      --operation "<M> <path>" An operation; uses its response body unless --request is given
      --request                Use the operation's request body (readOnly properties are dropped)
      --response <status>      Response status (default: first 2xx; writeOnly properties are dropped)
      --content-type <type>    Media type (default: application/json)
`;

const OPTIONS = {
  count: { type: "string", short: "c" },
  seed: { type: "string", default: "1" },
  output: { type: "string", short: "o" },
  "all-optionals": { type: "boolean" },
  optionals: { type: "string" },
  "min-items": { type: "string" },
  "max-items": { type: "string" },
  "use-examples": { type: "boolean" },
  "use-defaults": { type: "boolean" },
  overlay: { type: "string" },
  locale: { type: "string", default: "en" },
  "max-retries": { type: "string", default: "20" },
  "print-schema": { type: "boolean" },
  list: { type: "boolean" },
  "no-pretty": { type: "boolean" },
  help: { type: "boolean", short: "h" },
  schema: { type: "string" },
  operation: { type: "string" },
  request: { type: "boolean" },
  response: { type: "string" },
  "content-type": { type: "string" },
} as const;

type Flags = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>["values"];

async function main(): Promise<void> {
  const { values: flags, positionals } = parseCommandLine();
  if (flags.help || positionals.length === 0) {
    process.stdout.write(USAGE);
    return;
  }
  // Checked before anything imports a third-party package, so a fresh copy of the skill explains itself.
  if (!existsSync(join(HERE, "node_modules", "json-schema-faker"))) {
    throw new UsageError(`Dependencies are not installed. Run:\n  npm ci --prefix "${HERE}"`);
  }

  const [source, input] = positionals;
  if (source === undefined || !["zod", "openapi", "json-schema"].includes(source) || input === undefined || positionals.length > 2) {
    throw new UsageError(`Expected "<zod|openapi|json-schema> <file>".\n\n${USAGE}`);
  }

  if (flags.list) {
    process.stdout.write(`${await listTargets(source, input)}\n`);
    return;
  }

  const target = await loadTarget(source, input, flags);
  for (const warning of target.warnings ?? []) process.stderr.write(`warning: ${warning}\n`);

  const { applyOverlay, generateValid, walkSchema } = await import("./lib/generate-core.mts");
  if (flags.overlay !== undefined) applyOverlay(target.schema, readJsonObject(flags.overlay, "overlay"));
  if (flags["print-schema"]) {
    process.stdout.write(`${JSON.stringify(target.schema, null, 2)}\n`);
    return;
  }

  const validate = target.validate ?? (await import("./lib/json-schema-validator.mts")).createJsonSchemaValidator(target.schema);
  const fakerMethods = collectFakerMethods(target.schema, walkSchema);
  const faker = fakerMethods.length > 0 ? await loadFaker(flags.locale, fakerMethods) : undefined;
  const count = flags.count === undefined ? 1 : toInteger(flags.count, "--count", 1);
  const items = await generateValid({
    schema: target.schema,
    validate,
    count,
    seed: toInteger(flags.seed, "--seed", 0),
    maxRetries: toInteger(flags["max-retries"], "--max-retries", 1),
    ...(faker === undefined ? {} : { faker }),
    jsfOptions: {
      ...target.jsfOptions,
      ...jsfOptionsFromFlags(flags),
      propAliases: { "x-faker": "faker" },
      ...(faker === undefined ? {} : { extensions: { faker } }),
    },
  });

  const result = flags.count === undefined ? items[0] : items;
  const json = JSON.stringify(result, (_key, value) => (typeof value === "bigint" ? Number(value) : value), flags["no-pretty"] ? 0 : 2);
  if (flags.output === undefined) {
    process.stdout.write(`${json}\n`);
  } else {
    const path = resolve(flags.output);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${json}\n`);
    process.stdout.write(`Wrote ${count} item${count === 1 ? "" : "s"} to ${path}\n`);
  }
}

function parseCommandLine() {
  try {
    return parseArgs({ allowPositionals: true, options: OPTIONS });
  } catch (error) {
    throw new UsageError(`${errorMessage(error)}\n\n${USAGE}`);
  }
}

async function listTargets(source: string, input: string): Promise<string> {
  if (source === "zod") {
    const { listZodExports } = await import("./lib/from-zod.mts");
    const { names } = await listZodExports(input);
    return ["Zod schemas:", ...names.map((name) => `  ${name}`)].join("\n");
  }
  if (source === "openapi") {
    const { listOpenApiTargets } = await import("./lib/from-openapi.mts");
    const { schemas, operations } = listOpenApiTargets(input);
    return ["Schemas (--schema):", ...schemas.map((name) => `  ${name}`), "Operations (--operation):", ...operations.map((line) => `  ${line}`)].join("\n");
  }
  throw new UsageError("--list is only available for zod and openapi.");
}

async function loadTarget(source: string, input: string, flags: Flags): Promise<Target> {
  const openApiFlag = (["schema", "operation", "request", "response", "content-type"] as const).find((name) => flags[name] !== undefined);
  if (source !== "openapi" && openApiFlag !== undefined) {
    throw new UsageError(`--${openApiFlag} only applies to the openapi subcommand.`);
  }
  if (source === "zod") {
    return (await import("./lib/from-zod.mts")).loadZodTarget(input);
  }
  if (source === "openapi") {
    if (flags.schema !== undefined && flags.operation !== undefined) throw new UsageError("Use either --schema or --operation, not both.");
    if (flags.request && flags.response !== undefined) throw new UsageError("Use either --request or --response, not both.");
    if (flags.operation === undefined && (flags.request || flags.response !== undefined)) {
      throw new UsageError("--request and --response need --operation.");
    }
    return (await import("./lib/from-openapi.mts")).loadOpenApiTarget(input, {
      schema: flags.schema,
      operation: flags.operation,
      request: flags.request,
      response: flags.response,
      contentType: flags["content-type"],
    });
  }
  return { schema: readJsonObject(input, "JSON Schema") };
}

function jsfOptionsFromFlags(flags: Flags): GenerateOptions {
  const options: GenerateOptions = {};
  if (flags["all-optionals"]) options.alwaysFakeOptionals = true;
  if (flags["use-examples"]) options.useExamplesValue = true;
  if (flags["use-defaults"]) options.useDefaultValue = true;
  if (flags["min-items"] !== undefined) options.minItems = toInteger(flags["min-items"], "--min-items", 0);
  if (flags["max-items"] !== undefined) options.maxItems = toInteger(flags["max-items"], "--max-items", 0);
  if (flags.optionals !== undefined) {
    const probability = Number(flags.optionals);
    if (!(probability >= 0 && probability <= 1)) throw new UsageError("--optionals must be a number between 0 and 1.");
    options.optionalsProbability = probability;
  }
  return options;
}

/** Method paths named by `faker` / `x-faker` keywords, e.g. ["person.fullName"]. */
function collectFakerMethods(schema: SchemaNode, walkSchema: (node: unknown, visit: (node: SchemaNode) => void) => void): string[] {
  const methods: string[] = [];
  const visit = (node: SchemaNode) => {
    for (const keyword of ["faker", "x-faker"]) {
      const value: unknown = node[keyword];
      if (typeof value === "string") methods.push(value);
      else if (value !== null && typeof value === "object") methods.push(...Object.keys(value));
    }
  };
  // OpenAPI targets carry their referenced schemas under `components`, which is not a schema keyword.
  for (const root of [schema, ...Object.values(schema.components?.schemas ?? {})]) walkSchema(root, visit);
  return methods;
}

async function loadFaker(locale: string, methods: string[]) {
  const { allFakers } = await import("@faker-js/faker");
  if (!Object.hasOwn(allFakers, locale)) throw new UsageError(`Unknown faker locale "${locale}". Examples: en, ja, de, fr, zh_CN.`);
  const faker = allFakers[locale as keyof typeof allFakers];
  // jsf silently falls back to random data for an unknown method, which would hide typos.
  for (const method of methods) {
    const resolved = method.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], faker);
    if (typeof resolved !== "function") {
      throw new UsageError(`Unknown faker method "${method}". See https://fakerjs.dev/api/ for the available "<module>.<method>" names.`);
    }
  }
  return faker;
}

function readJsonObject(file: string, label: string): SchemaNode {
  const path = resolve(file);
  if (!existsSync(path)) throw new UsageError(`${label} file not found: ${path}`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new UsageError(`${label} file ${path} is not valid JSON: ${errorMessage(error)}`);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new UsageError(`${label} file ${path} must contain a JSON object.`);
  }
  return value;
}

function toInteger(text: string, flag: string, min: number): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min) throw new UsageError(`${flag} must be an integer >= ${min}.`);
  return value;
}

main().catch((error: unknown) => {
  // Errors this CLI raises on purpose carry an exit code and a message meant for the user; anything else is a bug.
  if (error instanceof UsageError || error instanceof GenerationError) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exit(error.exitCode);
  }
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exit(2);
});
