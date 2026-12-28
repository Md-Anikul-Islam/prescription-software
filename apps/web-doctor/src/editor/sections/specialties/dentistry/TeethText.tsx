import { teethCross, teethParts } from "./teeth";

/** Text with its tooth selections drawn as quadrant crosses, as it prints. */
export function TeethText({ text }: { text: string }) {
  return (
    <>
      {teethParts(text).map((p, i) => (typeof p === "string" ? p : <TeethCrossView key={i} teeth={p} />))}
    </>
  );
}

export function TeethCrossView({ teeth }: { teeth: readonly string[] }) {
  const c = teethCross(teeth);
  return (
    <span className="rxe-teeth" role="img" aria-label={`Teeth ${teeth.join(", ")}`}>
      <span>{c.UR}</span>
      <span>{c.UL}</span>
      <span>{c.LR}</span>
      <span>{c.LL}</span>
    </span>
  );
}
