type Level = "info" | "warn" | "error";

function write(level: Level, scope: string, message: string, extra?: Record<string, unknown>): void {
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${message}`;
  const details = extra ? ` ${JSON.stringify(extra)}` : "";
  (level === "info" ? process.stdout : process.stderr).write(`${line}${details}\n`);
}

export function logger(scope: string) {
  return {
    info: (message: string, extra?: Record<string, unknown>) => write("info", scope, message, extra),
    warn: (message: string, extra?: Record<string, unknown>) => write("warn", scope, message, extra),
    error: (message: string, extra?: Record<string, unknown>) => write("error", scope, message, extra),
  };
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
