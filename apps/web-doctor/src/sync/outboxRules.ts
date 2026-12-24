/** Outbox rules as data (pure), so they can be tested without a browser. */

export type OutboxOp = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  /** Who made it: only sent while this doctor is signed in. */
  doctorId?: string;
  attempts?: number;
  lastError?: string;
};

/** Ops the signed-in doctor may send. One doctor's work never goes to another's account. */
export function opsFor<T extends { doctorId?: string }>(ops: T[], doctorId: string | undefined): T[] {
  return ops.filter((op) => !op.doctorId || op.doctorId === doctorId);
}

/** Marks ops from before owners were kept as the signed-in doctor's. */
export function claimOps<T extends { doctorId?: string }>(ops: T[], doctorId: string | undefined): T[] {
  return doctorId ? ops.map((op) => (op.doctorId ? op : { ...op, doctorId })) : ops;
}

/**
 * The outbox after a push. `current` is the outbox now, not when the push
 * began: ops added meanwhile, and other doctors' ops, stay as they are.
 */
export function afterPush<T extends OutboxOp>(
  current: T[],
  sentIds: Set<string>,
  acked: Set<string>,
  failed: Map<string, string>,
  maxAttempts: number,
): { remaining: T[]; dead: T[] } {
  const remaining: T[] = [];
  const dead: T[] = [];
  for (const op of current) {
    if (!sentIds.has(op.id)) remaining.push(op);
    else if (!acked.has(op.id)) {
      const next = { ...op, attempts: (op.attempts || 0) + 1, lastError: failed.get(op.id) || op.lastError };
      (next.attempts >= maxAttempts ? dead : remaining).push(next);
    }
  }
  return { remaining, dead };
}
