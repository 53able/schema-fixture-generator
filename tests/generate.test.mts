import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "../skills/schema-fixture-generator/scripts/node_modules/yaml/dist/index.js";
import { createJsonSchemaValidator } from "../skills/schema-fixture-generator/scripts/lib/json-schema-validator.mts";
import { Event, Range } from "./fixtures/dates-refine.ts";
import { Category } from "./fixtures/tree.ts";
import { User } from "./fixtures/user.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "../skills/schema-fixture-generator/scripts/generate.mts");
const fixture = (name: string): string => join(HERE, "fixtures", name);

/** Parsed CLI output; its shape is what each test asserts on. */
type Json = any;

function run(...args: string[]) {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function runJson(...args: string[]): Json {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

/** Validator for a named schema of an OpenAPI 3.1 document, or a hand-written 2020-12 equivalent. */
function validatorFor(schema: Record<string, unknown>) {
  const validate = createJsonSchemaValidator(schema);
  return async (value: unknown) => assert.deepEqual(await validate(value), [], JSON.stringify(value));
}

// The 3.0 Pet schema, written by hand in JSON Schema 2020-12 so the test does not reuse the CLI's own normalization.
const PET_30 = {
  $ref: "#/$defs/Pet",
  $defs: {
    Pet: {
      type: "object",
      required: ["id", "name", "owner", "weightKg", "secret"],
      additionalProperties: false,
      properties: {
        id: { type: "integer" },
        name: { type: "string", minLength: 1 },
        nickname: { type: ["string", "null"] },
        weightKg: { type: "integer", exclusiveMinimum: 5, maximum: 7 },
        secret: { type: "string", minLength: 8 },
        status: { enum: ["available", "sold", null] },
        owner: { $ref: "#/$defs/Owner" },
      },
    },
    Owner: {
      type: "object",
      required: ["email"],
      properties: {
        email: { type: "string", format: "email" },
        pets: { type: "array", items: { $ref: "#/$defs/Pet" } },
      },
    },
  },
};

test("json-schema: generates an array of valid items", async () => {
  const schema = JSON.parse(readFileSync(fixture("product.schema.json"), "utf8"));
  const items = runJson("json-schema", fixture("product.schema.json"), "--count", "3", "--seed", "5");
  assert.equal(items.length, 3);
  const assertValid = validatorFor(schema);
  for (const item of items) await assertValid(item);
});

test("json-schema: without --count a single value is emitted", () => {
  const value = runJson("json-schema", fixture("product.schema.json"));
  assert.equal(Array.isArray(value), false);
  assert.match(value.sku, /^[A-Z]{3}-[0-9]{4}$/);
});

test("same input and seed give byte-identical output", () => {
  const args = ["zod", `${fixture("user.ts")}#User`, "--count", "5", "--seed", "42"];
  const first = run(...args);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(run(...args).stdout, first.stdout);
  assert.notEqual(run(...args.slice(0, -1), "43").stdout, first.stdout);
});

test("faker overlay output is deterministic for a seed", () => {
  const args = ["zod", `${fixture("user.ts")}#User`, "--overlay", fixture("name-overlay.json"), "--count", "3", "--seed", "9"];
  assert.equal(run(...args).stdout, run(...args).stdout);
});

test("missing dependencies: prints the install command and exits 2", () => {
  // A copy of the skill's scripts without node_modules, as right after installing the skill.
  const directory = mkdtempSync(join(tmpdir(), "schema-fixture-generator-"));
  copyFileSync(CLI, join(directory, "generate.mts"));
  cpSync(join(dirname(CLI), "lib"), join(directory, "lib"), { recursive: true });
  const result = spawnSync(process.execPath, [join(directory, "generate.mts"), "json-schema", "x.json"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /npm ci --prefix/);
  assert.equal(result.stdout, "");
});

test("zod: every generated item passes safeParse", () => {
  const items = runJson("zod", `${fixture("user.ts")}#User`, "--count", "5", "--seed", "42");
  assert.equal(items.length, 5);
  for (const item of items) assert.equal(User.safeParse(item).success, true, JSON.stringify(item));
});

test("zod: z.date() is emitted as an ISO 8601 string", () => {
  const items = runJson("zod", `${fixture("dates-refine.ts")}#Event`, "--count", "5", "--all-optionals");
  for (const item of items) {
    assert.match(item.startsAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    assert.equal(typeof item.attendees, "number");
    const revived = { ...item, startsAt: new Date(item.startsAt), attendees: BigInt(item.attendees) };
    assert.equal(Event.safeParse(revived).success, true, JSON.stringify(item));
  }
});

test("zod: refinements hold for every item", () => {
  const items = runJson("zod", `${fixture("dates-refine.ts")}#Range`, "--count", "20");
  assert.equal(items.length, 20);
  for (const item of items) {
    assert.ok(item.a < item.b, JSON.stringify(item));
    assert.equal(Range.safeParse(item).success, true);
  }
});

test("zod: recursive schemas generate valid, finite trees", () => {
  const items = runJson("zod", fixture("tree.ts"), "--count", "5", "--all-optionals");
  for (const item of items) assert.equal(Category.safeParse(item).success, true, JSON.stringify(item));
  assert.ok(items.some((item: Json) => item.children.length > 0));
});

test("zod: an unsatisfiable schema exits 1 with the validation error and no stdout", () => {
  const result = run("zod", `${fixture("dates-refine.ts")}#Impossible`);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /after 20 attempts/);
  assert.match(result.stderr, /never valid/);
});

test("zod: an unknown export lists the candidates and exits 2", () => {
  const result = run("zod", `${fixture("user.ts")}#Nope`);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /- Role\n\s+- User/);
});

test("zod: several exports without a name is a usage error; a single export is picked", () => {
  const ambiguous = run("zod", fixture("user.ts"));
  assert.equal(ambiguous.status, 2);
  assert.match(ambiguous.stderr, /- User/);
  assert.deepEqual(Object.keys(runJson("zod", fixture("single.ts"))), ["ok"]);
});

test("zod is resolved from the schema's project, not bundled with the skill", () => {
  const manifest = JSON.parse(readFileSync(join(dirname(CLI), "package.json"), "utf8"));
  assert.equal("zod" in manifest.dependencies, false);
  assert.equal(manifest.dependencies["json-schema-faker"], "0.6.4");
});

test("openapi 3.0: items are valid and recursive arrays hold no nulls", async () => {
  const assertValid = validatorFor(PET_30);
  for (const extra of [[], ["--all-optionals"]]) {
    const items = runJson("openapi", fixture("petstore-3.0.yaml"), "--schema", "Pet", "--count", "5", ...extra);
    assert.equal(items.length, 5);
    for (const item of items) {
      await assertValid(item);
      assert.equal((item.owner.pets ?? []).includes(null), false);
    }
  }
});

test("openapi 3.0: boolean exclusiveMinimum excludes the bound; nullable admits null", () => {
  const items = runJson("openapi", fixture("petstore-3.0.yaml"), "--schema", "Pet", "--count", "40", "--all-optionals");
  const weights = new Set<number>(items.map((item: Json) => item.weightKg));
  assert.equal(weights.has(5), false);
  for (const weight of weights) assert.ok(weight === 6 || weight === 7);
  const nicknames: unknown[] = items.map((item: Json) => item.nickname);
  assert.ok(nicknames.every((nickname) => nickname === null || typeof nickname === "string"));
  assert.ok(nicknames.includes(null));
  assert.ok(items.every((item: Json) => [null, "available", "sold"].includes(item.status)));
});

test("openapi 3.1: items are valid against the document's own schema", async () => {
  const document = parseYaml(readFileSync(fixture("petstore-3.1.yaml"), "utf8"));
  const assertValid = validatorFor(document.components.schemas.Pet);
  const items = runJson("openapi", fixture("petstore-3.1.yaml"), "--schema", "Pet", "--count", "10", "--all-optionals");
  for (const item of items) {
    await assertValid(item);
    assert.ok(item.nickname === null || typeof item.nickname === "string");
  }
});

test("openapi: operations resolve to their schemas and drop directional properties", () => {
  const response = runJson("openapi", fixture("petstore-3.0.yaml"), "--operation", "GET /pets/{id}", "--response", "200", "--count", "5", "--all-optionals");
  for (const item of response) {
    assert.equal(typeof item.id, "number");
    assert.equal("secret" in item, false);
  }
  const request = runJson("openapi", fixture("petstore-3.0.yaml"), "--operation", "POST /pets", "--request", "--count", "5", "--all-optionals");
  for (const item of request) {
    assert.equal(typeof item.secret, "string");
    assert.equal("id" in item, false);
  }
  const notFound = runJson("openapi", fixture("petstore-3.0.yaml"), "--operation", "GET /pets/{id}", "--response", "404");
  assert.deepEqual(Object.keys(notFound).sort(), ["code", "message"]);
  const defaultResponse = runJson("openapi", fixture("petstore-3.0.yaml"), "--operation", "POST /pets");
  assert.equal(typeof defaultResponse.id, "number");
});

test("openapi: unknown targets list the candidates; Swagger 2.0 is rejected", () => {
  const schema = run("openapi", fixture("petstore-3.0.yaml"), "--schema", "Nope");
  assert.equal(schema.status, 2);
  assert.match(schema.stderr, /- Pet\n\s+- Owner/);
  const operation = run("openapi", fixture("petstore-3.0.yaml"), "--operation", "GET /nope");
  assert.equal(operation.status, 2);
  assert.match(operation.stderr, /GET \/pets\/\{id\}/);
  const swagger = run("openapi", fixture("swagger-2.0.yaml"), "--schema", "Pet");
  assert.equal(swagger.status, 2);
  assert.match(swagger.stderr, /Swagger 2\.0 is not supported/);
});

test("overlay: a faker keyword produces a realistic value that still validates", () => {
  const items = runJson("zod", `${fixture("user.ts")}#User`, "--overlay", fixture("name-overlay.json"), "--count", "5");
  for (const item of items) {
    assert.match(item.name, /^\S+ \S+/);
    assert.equal(User.safeParse(item).success, true);
  }
  const japanese = runJson("zod", `${fixture("user.ts")}#User`, "--overlay", fixture("name-overlay.json"), "--locale", "ja");
  assert.match(japanese.name, /[぀-ヿ一-鿿]/);
});

test("overlay: a pointer that matches nothing is a usage error", () => {
  const overlay = join(mkdtempSync(join(tmpdir(), "schema-fixture-generator-")), "overlay.json");
  writeFileSync(overlay, JSON.stringify({ "/properties/nope": { faker: "person.fullName" } }));
  const result = run("zod", `${fixture("user.ts")}#User`, "--overlay", overlay);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /does not point to a schema object/);
});

test("-o creates missing directories, writes the file and reports only the path and count on stdout", () => {
  const output = join(mkdtempSync(join(tmpdir(), "schema-fixture-generator-")), "nested/dir/users.json");
  const result = run("zod", `${fixture("user.ts")}#User`, "--count", "3", "-o", output);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, `Wrote 3 items to ${output}\n`);
  assert.equal(JSON.parse(readFileSync(output, "utf8")).length, 3);
});

test("--list names the selectable targets", () => {
  const zod = run("zod", fixture("user.ts"), "--list");
  assert.equal(zod.status, 0, zod.stderr);
  assert.equal(zod.stdout, "Zod schemas:\n  Role\n  User\n");
  const openapi = run("openapi", fixture("petstore-3.0.yaml"), "--list");
  assert.equal(openapi.status, 0, openapi.stderr);
  for (const expected of ["  Pet\n", "  Owner\n", "POST /pets [request] [responses: 201]", "GET /pets/{id} [responses: 200, 404]"]) {
    assert.ok(openapi.stdout.includes(expected), expected);
  }
});

test("--print-schema shows the schema overlays are applied to", () => {
  const schema = runJson("zod", `${fixture("user.ts")}#User`, "--print-schema", "--overlay", fixture("name-overlay.json"));
  assert.equal(schema.properties.name.faker, "person.fullName");
});

test("usage errors exit 2", () => {
  assert.equal(run("csv", "x").status, 2);
  assert.equal(run("zod", fixture("user.ts"), "--count", "0").status, 2);
  assert.equal(run("zod", fixture("user.ts"), "--schema", "User").status, 2);
  assert.equal(run("zod", fixture("missing.ts")).status, 2);
  assert.equal(run("zod", fixture("user.ts"), "--bogus").status, 2);
});

test("openapi 3.0: a nullable inline schema at the root of an operation still resolves its refs", () => {
  const items = runJson("openapi", fixture("inline-nullable-3.0.yaml"), "--operation", "GET /current-pet", "--count", "20");
  for (const item of items) assert.ok(item === null || (typeof item.name === "string" && item.name.length > 0), JSON.stringify(item));
  assert.ok(items.some((item: Json) => item !== null));
});

test("zod: a default export is found in a project without \"type\": \"module\"", () => {
  const file = fixture("cjs-project/default-export.ts");
  assert.equal(run("zod", file, "--list").stdout, "Zod schemas:\n  default\n");
  assert.equal(typeof runJson("zod", file).label, "string");
});

test("json-schema: 2019-09 is supported; draft-04 and non-object files are clean usage errors", () => {
  const value = runJson("json-schema", fixture("draft-2019-09.schema.json"));
  assert.ok(value.n >= 1 && value.n <= 3);
  const draft04 = run("json-schema", fixture("draft-04.schema.json"));
  assert.equal(draft04.status, 2);
  assert.match(draft04.stderr, /^error: Unsupported JSON Schema dialect/);
  const directory = mkdtempSync(join(tmpdir(), "schema-fixture-generator-"));
  writeFileSync(join(directory, "null.json"), "null");
  const notObject = run("json-schema", join(directory, "null.json"));
  assert.equal(notObject.status, 2);
  assert.match(notObject.stderr, /^error: JSON Schema file .* must contain a JSON object\.\n$/);
});

test("overlay: an unknown faker method is a usage error, not silently random data", () => {
  const overlay = join(mkdtempSync(join(tmpdir(), "schema-fixture-generator-")), "overlay.json");
  writeFileSync(overlay, JSON.stringify({ "/properties/name": { faker: "person.nope" } }));
  const result = run("zod", `${fixture("user.ts")}#User`, "--overlay", overlay);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Unknown faker method "person\.nope"/);
});

test("a property that is merely named faker is not treated as a faker keyword", () => {
  const directory = mkdtempSync(join(tmpdir(), "schema-fixture-generator-"));
  const schema = join(directory, "schema.json");
  writeFileSync(schema, JSON.stringify({ type: "object", required: ["faker"], properties: { faker: { type: "string" } } }));
  assert.equal(typeof runJson("json-schema", schema).faker, "string");
});

test("openapi and json-schema output is deterministic for a seed", () => {
  for (const args of [
    ["openapi", fixture("petstore-3.0.yaml"), "--schema", "Pet", "--count", "5", "--seed", "7"],
    ["json-schema", fixture("product.schema.json"), "--count", "5", "--seed", "7"],
  ]) {
    const first = run(...args);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(run(...args).stdout, first.stdout);
  }
});
