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
  minDate,
}: {
  value: string;
  onChange: (v: string) => void;
  align?: "left" | "right";
  minDate?: string;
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
              const disabled = Boolean(minDate && iso < minDate);
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if (disabled) return;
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
                    opacity: disabled ? 0.3 : 1,
                    cursor: disabled ? "not-allowed" : "pointer",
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
  searchable = true,
  searchPlaceholder = "Search…",
}: {
  value: string | number;
  options: Array<{ value: string | number; label: string }>;
  onChange: (v: string) => void;
  align?: "left" | "right";
  searchable?: boolean;
  searchPlaceholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 220,
  });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", keyHandler);
    };
  }, []);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const current = options.find((o) => String(o.value) === String(value));
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) => o.label.toLowerCase().includes(q))
    : options;

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => {
          if (!open && ref.current) {
            const r = ref.current.getBoundingClientRect();
            const width = Math.max(r.width, 220);
            const left =
              align === "left"
                ? r.left
                : Math.min(r.left, Math.max(12, window.innerWidth - width - 12));
            const openUp = r.bottom + 280 > window.innerHeight && r.top > 280;
            const top = openUp ? Math.max(12, r.top - 280) : r.bottom + 6;
            setPos({ top, left, width });
          }
          setOpen((o) => !o);
        }}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          padding: "9px 12px",
          borderRadius: "11px",
          border: "1px solid var(--line, #d9d6cf)",
          background: "var(--white, #fffefa)",
          color: "var(--ink, #1c1b1a)",
          fontSize: "13px",
          fontWeight: 500,
          cursor: "pointer",
          minWidth: "150px",
        }}
      >
        <span className="truncate">{current?.label ?? ""}</span>
        <ChevronDown
          size={15}
          style={{
            opacity: 0.65,
            flexShrink: 0,
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform 0.15s ease",
          }}
        />
      </button>

      {open && (
        <div
          style={{
            position: "fixed",
            top: pos.top,
            left: pos.left,
            width: pos.width,
            zIndex: 9999,
            padding: "8px",
            borderRadius: "14px",
            border: "1px solid var(--line, #e4e0d8)",
            background: "var(--card, #faf9f5)",
            boxShadow: "0 14px 36px rgba(28, 25, 23, 0.18)",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
          }}
        >
          {searchable && (
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              style={{
                padding: "7px 10px",
                fontSize: "13px",
                borderRadius: "9px",
                border: "1px solid var(--line, #e4e0d8)",
                background: "var(--white, #fffefa)",
              }}
            />
          )}
          <div
            style={{
              maxHeight: "220px",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "2px",
            }}
          >
            {filtered.length === 0 ? (
              <div style={{ padding: "10px", fontSize: "12px", opacity: 0.6, textAlign: "center" }}>
                No matching options
              </div>
            ) : (
              filtered.map((opt) => {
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
                      justifyContent: "flex-start",
                      padding: "8px 10px",
                      borderRadius: "9px",
                      border: "none",
                      background: selected ? "var(--yellow, #fcd06b)" : "transparent",
                      color: selected ? "#1c1b1a" : "inherit",
                      fontWeight: selected ? 600 : 450,
                      fontSize: "13px",
                      cursor: "pointer",
                      width: "100%",
                    }}
                  >
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
export function TimePicker({
  value,
  onChange,
  minTime,
}: {
  value: string;
  onChange: (v: string) => void;
  minTime?: string;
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

  const minTotal = (() => {
    if (!minTime || !/^\d{2}:\d{2}$/.test(minTime)) return -1;
    const [mh, mm] = minTime.split(":").map(Number);
    return mh * 60 + mm;
  })();

  const to24 = (nextH12: number, nextPeriod: "AM" | "PM") => {
    let h = nextH12 % 12;
    if (nextPeriod === "PM") h += 12;
    return h;
  };

  const setTime = (nextH12: number, nextMin: number, nextPeriod: "AM" | "PM") => {
    let total = to24(nextH12, nextPeriod) * 60 + nextMin;
    if (minTotal >= 0 && total < minTotal) total = minTotal;
    const h = Math.floor(total / 60);
    const m = total % 60;
    onChange(`${pad(h)}:${pad(m)}`);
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
            {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((hr) => {
              const candH24 = to24(hr, period);
              const hourDisabled = minTotal >= 0 && candH24 * 60 + 59 < minTotal;
              return (
                <button
                  key={hr}
                  type="button"
                  disabled={hourDisabled}
                  onClick={() => !hourDisabled && setTime(hr, minute, period)}
                  style={{
                    padding: "6px",
                    borderRadius: "8px",
                    border: "none",
                    background: hr === h12 ? "var(--accent, #f5b841)" : "transparent",
                    color: hr === h12 ? "#1c1917" : "inherit",
                    fontWeight: hr === h12 ? 600 : 400,
                    fontSize: "13px",
                    opacity: hourDisabled ? 0.3 : 1,
                    cursor: hourDisabled ? "not-allowed" : "pointer",
                  }}
                >
                  {pad(hr)}
                </button>
              );
            })}
          </div>
          <div style={{ maxHeight: "200px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "2px" }}>
            {Array.from({ length: 60 }, (_, min) => {
              const minDisabled = minTotal >= 0 && h24 * 60 + min < minTotal;
              return (
                <button
                  key={min}
                  type="button"
                  disabled={minDisabled}
                  onClick={() => !minDisabled && setTime(h12, min, period)}
                  style={{
                    padding: "6px",
                    borderRadius: "8px",
                    border: "none",
                    background: min === minute ? "var(--accent, #f5b841)" : "transparent",
                    color: min === minute ? "#1c1917" : "inherit",
                    fontWeight: min === minute ? 600 : 400,
                    fontSize: "13px",
                    opacity: minDisabled ? 0.3 : 1,
                    cursor: minDisabled ? "not-allowed" : "pointer",
                  }}
                >
                  {pad(min)}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            {(["AM", "PM"] as const).map((p) => {
              const periodDisabled = p === "AM" && minTotal >= 12 * 60;
              return (
                <button
                  key={p}
                  type="button"
                  disabled={periodDisabled}
                  onClick={() => !periodDisabled && setTime(h12, minute, p)}
                  style={{
                    padding: "8px 6px",
                    borderRadius: "8px",
                    border: "none",
                    background: p === period ? "var(--accent, #f5b841)" : "var(--soft, #f8f6f2)",
                    color: p === period ? "#1c1917" : "inherit",
                    fontWeight: p === period ? 600 : 500,
                    fontSize: "13px",
                    opacity: periodDisabled ? 0.3 : 1,
                    cursor: periodDisabled ? "not-allowed" : "pointer",
                  }}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
