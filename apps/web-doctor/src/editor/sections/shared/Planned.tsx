import type { ReactNode } from "react";

/** Marks what a scaffolded editor area will hold, and which task builds it. */
export function Planned({ task, children }: { task: string; children: ReactNode }) {
  return (
    <div className="rxe-planned">
      <span className="rxe-planned-task">{task}</span>
      <span>{children}</span>
    </div>
  );
}
