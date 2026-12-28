/** Reads an event stream piece by piece; calls back with each event's name. */
export function sseReader(onEvent: (name: string) => void): (chunk: string) => void {
  let rest = "";
  return (chunk) => {
    // A message can be split across chunks: the unfinished end waits for the next one.
    const parts = (rest + chunk).split("\n\n");
    rest = parts.pop() ?? "";
    for (const part of parts) {
      const line = part.split("\n").find((l) => l.startsWith("event:"));
      if (line) onEvent(line.slice(6).trim());
    }
  };
}

/** Collects names that arrive close together, then hands them over once. */
export function grouped(run: (names: Set<string>) => void, waitMs = 150): (names: string[]) => void {
  let waiting = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (names) => {
    names.forEach((n) => waiting.add(n));
    timer ??= setTimeout(() => {
      const now = waiting;
      waiting = new Set();
      timer = undefined;
      run(now);
    }, waitMs);
  };
}

/** 1s, 2s, 4s… up to 30s, partly random so devices do not all return together. */
export function retryDelay(failures: number, random = Math.random()): number {
  const full = Math.min(30_000, 1000 * 2 ** Math.min(failures, 5));
  return Math.round(full * (0.5 + random / 2));
}
