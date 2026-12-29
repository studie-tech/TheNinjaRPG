/** Labels with their values in two columns. */
export function DetailRows({ rows }: { rows: { label: string; value: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-[16px] gap-y-[6px]">
      {rows.map((row, index) => (
        // Rows can repeat, such as two upgrades of one kind that are not in use.
        <div
          key={`${row.label}-${index}`}
          className="text-scaled-12.5/17 flex min-w-0 justify-between gap-[6px]"
        >
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="text-right font-bold">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
