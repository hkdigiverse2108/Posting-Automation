import { useState, useRef, useEffect } from "react";
import { CalendarDays, Clock, ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function formatDateLabel(isoDate: string) {
  if (!isoDate) return "Select date";
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
}

function formatTimeLabel(time24: string) {
  const [hStr, mStr] = time24.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return time24;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${pad(h12)}:${pad(m)} ${period}`;
}

export function DatePicker({
  value,
  onChange,
  align = "left",
}: {
  value: string;
  onChange: (v: string) => void;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number; width?: number }>({ top: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const [y, m] = value.split("-").map(Number);
  const [viewYear, setViewYear] = useState(y || new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState((m || new Date().getMonth() + 1) - 1);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const firstDay = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const today = new Date();
  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((v) => v - 1);
    } else setViewMonth((v) => v - 1);
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((v) => v + 1);
    } else setViewMonth((v) => v + 1);
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => {
          if (!open && ref.current) {
            const r = ref.current.getBoundingClientRect();
            setPos({ top: r.bottom + 6, left: r.left });
          }
          setOpen((o) => !o);
        }}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 12px",
          borderRadius: "10px",
          border: "1px solid var(--line, #e2ddd5)",
          background: "var(--card, #ffffff)",
          color: "var(--ink, #1c1917)",
          fontSize: "14px",
          fontWeight: 500,
          cursor: "pointer",
        }}
      >
        <span>{formatDateLabel(value)}</span>
        <CalendarDays size={16} style={{ opacity: 0.65 }} />
      </button>

      {open && (
        <div
          style={{
            position: "fixed",
            top: pos.top,
            ...(pos.right !== undefined ? { right: pos.right } : { left: pos.left }),
            zIndex: 9999,
            width: "268px",
            padding: "12px",
            borderRadius: "14px",
            border: "1px solid var(--line, #e2ddd5)",
            background: "var(--card, #ffffff)",
            boxShadow: "0 12px 32px rgba(28, 25, 23, 0.14)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "10px",
            }}
          >
            <strong style={{ fontSize: "14px" }}>
            <span style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
              <select
                aria-label="Month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                style={{
                  border: "1px solid var(--line, #e2ddd5)",
                  borderRadius: "6px",
                  padding: "2px 4px",
                  fontSize: "13px",
                  fontWeight: 600,
                  background: "var(--card, #fff)",
                  color: "var(--ink, #1c1917)",
                }}
              >
                {MONTHS.map((name, idx) => (
                  <option key={name} value={idx}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                style={{
                  border: "1px solid var(--line, #e2ddd5)",
                  borderRadius: "6px",
                  padding: "2px 4px",
                  fontSize: "13px",
                  fontWeight: 600,
                  background: "var(--card, #fff)",
                  color: "var(--ink, #1c1917)",
                }}
              >
                {Array.from({ length: 16 }, (_, i) => 2020 + i).map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </span>
            </strong>
            <div style={{ display: "flex", gap: "4px" }}>
              <button
                type="button"
                className="icon"
                onClick={prevMonth}
                aria-label="Previous month"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                className="icon"
                onClick={nextMonth}
                aria-label="Next month"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              gap: "2px",
              textAlign: "center",
              fontSize: "11px",
              opacity: 0.6,
              marginBottom: "6px",
            }}
          >
            {DAYS.map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              gap: "2px",
            }}
          >
            {cells.map((day, idx) => {
              if (!day) return <div key={idx} />;
              const iso = `${viewYear}-${pad(viewMonth + 1)}-${pad(day)}`;
              const selected = iso === value;
              const isToday = iso === todayIso;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  style={{
                    height: "32px",
                    borderRadius: "8px",
                    border: isToday && !selected ? "1px solid var(--accent, #f5b841)" : "none",
                    background: selected
                      ? "var(--accent, #f5b841)"
                      : "transparent",
                    color: selected ? "#1c1917" : "inherit",
                    fontWeight: selected || isToday ? 600 : 400,
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginTop: "8px",
              paddingTop: "8px",
              borderTop: "1px solid var(--line, #e2ddd5)",
            }}
          >
            {value ? (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: "6px",
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  opacity: 0.7,
                }}
              >
                Clear
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => {
                onChange(todayIso);
                setViewYear(today.getFullYear());
                setViewMonth(today.getMonth());
                setOpen(false);
              }}
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "4px 10px",
                borderRadius: "6px",
                background: "var(--soft, #f4f1ea)",
                border: "none",
                cursor: "pointer",
              }}
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const TIME_SLOTS: string[] = [];
for (let h = 0; h < 24; h++) {
  for (let m = 0; m < 60; m += 30) {
    TIME_SLOTS.push(`${pad(h)}:${pad(m)}`);
  }
}

export function Select({
  value,
  options,
  onChange,
  align = "right",
}: {
  value: string | number;
  options: Array<{ value: string | number; label: string }>;
  onChange: (v: string) => void;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number; width?: number }>({ top: 0 });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const current = options.find((o) => String(o.value) === String(value));

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => {
          if (!open && ref.current) {
            const r = ref.current.getBoundingClientRect();
            setPos({ top: r.bottom + 6, left: r.left, width: r.width });
          }
          setOpen((o) => !o);
        }}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          padding: "7px 12px",
          borderRadius: "10px",
          border: "1px solid var(--line, #e2ddd5)",
          background: "var(--card, #ffffff)",
          color: "var(--ink, #1c1917)",
          fontSize: "13px",
          fontWeight: 500,
          cursor: "pointer",
          minWidth: "140px",
        }}
      >
        <span className="truncate">{current?.label ?? ""}</span>
        <ChevronDown size={14} style={{ opacity: 0.65, flexShrink: 0 }} />
      </button>

      {open && (
        <div
          style={{
            position: "fixed",
            top: pos.top,
            left: pos.left,
            width: pos.width,
            zIndex: 9999,
            maxHeight: "220px",
            overflowY: "auto",
            padding: "6px",
            borderRadius: "14px",
            border: "1px solid var(--line, #e2ddd5)",
            background: "var(--card, #ffffff)",
            boxShadow: "0 12px 32px rgba(28, 25, 23, 0.14)",
            display: "flex",
            flexDirection: "column",
            gap: "2px",
          }}
        >
          {options.map((opt) => {
            const selected = String(opt.value) === String(value);
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => {
                  onChange(String(opt.value));
                  setOpen(false);
                }}
                style={{
                  textAlign: "left",
                  padding: "7px 10px",
                  borderRadius: "8px",
                  border: "none",
                  background: selected
                    ? "var(--accent, #f5b841)"
                    : "transparent",
                  color: selected ? "#1c1917" : "inherit",
                  fontWeight: selected ? 600 : 400,
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
export function TimePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const [hStr, mStr] = (value || "18:00").split(":");
  const h24 = Number(hStr) || 0;
  const minute = Number(mStr) || 0;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;

  const setTime = (nextH12: number, nextMin: number, nextPeriod: "AM" | "PM") => {
    let h = nextH12 % 12;
    if (nextPeriod === "PM") h += 12;
    onChange(`${pad(h)}:${pad(nextMin)}`);
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 12px",
          borderRadius: "10px",
          border: "1px solid var(--line, #e2ddd5)",
          background: "var(--card, #ffffff)",
          color: "var(--ink, #1c1917)",
          fontSize: "14px",
          fontWeight: 500,
          cursor: "pointer",
        }}
      >
        <span>{formatTimeLabel(value)}</span>
        <Clock size={16} style={{ opacity: 0.65 }} />
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            right: 0,
            zIndex: 60,
            padding: "8px",
            borderRadius: "14px",
            border: "1px solid var(--line, #e2ddd5)",
            background: "var(--card, #ffffff)",
            boxShadow: "0 12px 32px rgba(28, 25, 23, 0.14)",
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr",
            gap: "6px",
          }}
        >
          <div style={{ maxHeight: "200px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "2px" }}>
            {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((hr) => (
              <button
                key={hr}
                type="button"
                onClick={() => setTime(hr, minute, period)}
                style={{
                  padding: "6px",
                  borderRadius: "8px",
                  border: "none",
                  background: hr === h12 ? "var(--accent, #f5b841)" : "transparent",
                  color: hr === h12 ? "#1c1917" : "inherit",
                  fontWeight: hr === h12 ? 600 : 400,
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                {pad(hr)}
              </button>
            ))}
          </div>
          <div style={{ maxHeight: "200px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "2px" }}>
            {Array.from({ length: 60 }, (_, min) => (
              <button
                key={min}
                type="button"
                onClick={() => setTime(h12, min, period)}
                style={{
                  padding: "6px",
                  borderRadius: "8px",
                  border: "none",
                  background: min === minute ? "var(--accent, #f5b841)" : "transparent",
                  color: min === minute ? "#1c1917" : "inherit",
                  fontWeight: min === minute ? 600 : 400,
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                {pad(min)}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            {(["AM", "PM"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setTime(h12, minute, p)}
                style={{
                  padding: "8px 6px",
                  borderRadius: "8px",
                  border: "none",
                  background: p === period ? "var(--accent, #f5b841)" : "var(--soft, #f8f6f2)",
                  color: p === period ? "#1c1917" : "inherit",
                  fontWeight: p === period ? 600 : 500,
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
