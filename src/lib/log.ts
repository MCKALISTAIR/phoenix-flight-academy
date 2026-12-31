/**
 * The one place that writes to the console. Never pass customer details or
 * credentials: hosted logs are readable by anyone with project access.
 */
export function logError(context: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  console.error(`[${context}] ${detail}`);
}
