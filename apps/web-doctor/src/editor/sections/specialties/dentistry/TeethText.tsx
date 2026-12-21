import { splitTeeth, teethCross } from "./teeth";

/** Text with its tooth selection drawn as the quadrant cross, as it prints. */
export function TeethText({ text }: { text: string }) {
  const t = splitTeeth(text);
  if (!t) return <>{text}</>;
  return (
    <>
      {t.before}
      <TeethCrossView teeth={t.teeth} />
      {t.after}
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
