/** "+" on a suggestion that can be added, "✓" on one already in the section. */
export function PickMark({ added }: { added: boolean }) {
  if (!added) return <span aria-hidden="true">+</span>;
  return (
    <span className="rxe-pick-tick">
      <span aria-hidden="true">✓</span>
      <span className="sr-only">Already added: </span>
    </span>
  );
}
