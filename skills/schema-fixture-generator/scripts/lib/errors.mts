/** Wrong invocation or unusable input. Exit code 2. */
export class UsageError extends Error {
  readonly exitCode = 2;
}

/** The schema was usable but no valid value could be produced. Exit code 1. */
export class GenerationError extends Error {
  readonly exitCode = 1;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Indented list of candidates for "not found" messages. */
export function bulletList(names: string[]): string {
  return names.length === 0 ? "  (none)" : names.map((name) => `  - ${name}`).join("\n");
}
