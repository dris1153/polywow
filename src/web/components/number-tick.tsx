/** Re-mounts on every value change so the number slides in; see `.number-tick` in styles.css. */
export function NumberTick({ value }: { value: number | string }) {
  return (
    <span key={value} className="number-tick inline-block">
      {value}
    </span>
  );
}
