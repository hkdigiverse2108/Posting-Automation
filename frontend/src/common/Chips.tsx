import { MODS } from "./constants";

export default function Chips({
  value,
  onChange,
}: {
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="row">
      {Object.entries(MODS).map(([k, v]) => (
        <button
          type="button"
          key={k}
          aria-pressed={value.includes(k)}
          className={value.includes(k) ? "chip on" : "chip"}
          onClick={() =>
            onChange(
              value.includes(k) ? value.filter((x) => x !== k) : [...value, k],
            )
          }
        >
          {v}
        </button>
      ))}
    </div>
  );
}
