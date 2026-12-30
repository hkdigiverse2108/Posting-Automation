import { useState } from "react";
import { CalendarClock, SlidersHorizontal, Plus } from "lucide-react";
import { iso } from "../../common/date";
import { DatePicker, TimePicker } from "./DateTimePicker";
import { api } from "../../services/api";
import type { Account, Post } from "../../types";
import { Modal, Net, useHub, useJob, platforms, status } from "./ui";

export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export function defaultTimeForDate(date: string): string {
  const todayStr = iso(new Date());
  if (date > todayStr) return "18:00";
  const now = new Date();
  const sixPm = new Date(date + "T18:00:00");
  if (now.getTime() < sixPm.getTime()) return "18:00";
  return now.toTimeString().slice(0, 5);
}
export function timestamp(date: string, time: string) {
  const d = new Date(date + "T" + time);
  if (
    !Number.isFinite(+d) ||
    iso(d) !== date ||
    d.toTimeString().slice(0, 5) !== time
  )
    throw Error("Choose a valid local date and time.");
  return d.getTime() / 1000;
}

export function QuickTimes({
  day,
  onSelect,
}: {
  day: string;
  onSelect: (time: string) => void;
}) {
  const options = ["09:00", "13:00", "18:00"].filter(
    (t) => new Date(day + "T" + t).getTime() > Date.now(),
  );
  if (!options.length) return null;
  return (
    <div className="times">
      {options.map((t) => (
        <button
          key={t}
          aria-label={"Create on " + day + " at " + t}
          onClick={() => onSelect(t)}
        >
          <Plus />
          {t}
        </button>
      ))}
    </div>
  );
}

export function MovePost({
  post,
  day,
  close,
  saved,
}: {
  post: Post;
  day: string;
  close: () => void;
  saved: (due: number) => void;
}) {
  const { w, notify } = useHub();
  const { run, busy, error } = useJob();
  const [date, change] = useState(day),
    [time, set] = useState(
      new Date(post.due * 1000).toTimeString().slice(0, 5),
    );
  const draft = status(post) === "draft";
  return (
    <Modal
      title={draft ? "Move draft" : "Reschedule post"}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="pad stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const due = timestamp(date, time);
            await api("/posts/" + post.id + "/move", "PUT", {
              due,
              revision: post.revision,
            });
            notify(draft ? "Draft moved" : "Post rescheduled");
            saved(due);
          });
        }}
      >
        <div>
          <h2>{post.title}</h2>
          <small>
            Previously{" "}
            {new Date(post.due * 1000).toLocaleString("en-IN", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </small>
        </div>
        <div className="row">
          {post.deliveries.map((d) => {
            const a = w.accounts.find((a) => a.id === d.account);
            return (
              a && (
                <span className="inline" key={d.id}>
                  <Net n={a.network} />
                  {a.name}
                </span>
              )
            );
          })}
        </div>
        <div className="pair">
          <label>
            Date
            <DatePicker
              value={date}
              minDate={iso(new Date())}
              onChange={(nextDate) => {
                change(nextDate);
                if (
                  nextDate === iso(new Date()) &&
                  time < new Date().toTimeString().slice(0, 5)
                ) {
                  set(defaultTimeForDate(nextDate));
                }
              }}
            />
          </label>
          <label>
            Time
            <TimePicker
              value={time}
              minTime={
                date === iso(new Date())
                  ? new Date().toTimeString().slice(0, 5)
                  : undefined
              }
              onChange={set}
            />
          </label>
        </div>
        <small>
          {zone} ·{" "}
          {draft
            ? "This stays a draft."
            : "This changes the time for all destinations shown."}
        </small>
        {error && (
          <p role="alert" className="err">
            {error}
          </p>
        )}
        <div className="bar">
          <button disabled={busy} type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            <CalendarClock />
            {draft ? "Move draft" : "Reschedule"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export type Settings = Record<number, { when?: string; caption?: string }>;
export function Customise({
  accounts,
  values,
  update,
  date,
  time,
  caption,
  story,
  onGenerateAi,
  aiBusy,
}: {
  accounts: Account[];
  values: Settings;
  update: (s: Settings) => void;
  date: string;
  time: string;
  caption: string;
  story: boolean;
  onGenerateAi?: () => void;
  aiBusy?: boolean;
}) {
  if (accounts.length < 1 && !accounts.some((a) => values[a.id])) return null;
  const total = accounts.filter(
    (a) =>
      values[a.id]?.when !== undefined || values[a.id]?.caption !== undefined,
  ).length;
  return (
    <details className="customise">
      <summary>
        <SlidersHorizontal />
        Customise by account {total > 0 && " · " + total}
      </summary>
      <div className="stack">
        <div className="bar" style={{ gap: "8px", flexWrap: "wrap" }}>
          <small>
            Different times or captions create separate calendar posts. Each can
            be edited independently.
          </small>
          {onGenerateAi && (
            <button
              type="button"
              className="primary"
              disabled={aiBusy}
              style={{ padding: "5px 12px", fontSize: "12px", borderRadius: "999px" }}
              onClick={onGenerateAi}
            >
              {aiBusy ? "Generating…" : "✨ Generate AI Captions"}
            </button>
          )}
        </div>
        {accounts.map((a) => {
          const current = values[a.id] || {};
          const change = (part: Settings[number]) =>
            update({ ...values, [a.id]: { ...current, ...part } });
          return (
            <div key={a.id} className="stack variant">
              <div className="inline">
                <Net n={a.network} />
                <b>{a.name}</b>
                <small>{platforms[a.network]}</small>
              </div>
              <div className="row">
                <button
                  type="button"
                  className={current.when !== undefined ? "primary" : "outline"}
                  style={{ padding: "4px 12px", fontSize: "12px", borderRadius: "999px" }}
                  onClick={() =>
                    change({
                      when: current.when === undefined ? date + "T" + time : undefined,
                    })
                  }
                >
                  {current.when !== undefined ? "✓ Custom time" : "+ Custom time"}
                </button>
                <button
                  type="button"
                  className={current.caption !== undefined ? "primary" : "outline"}
                  style={{ padding: "4px 12px", fontSize: "12px", borderRadius: "999px" }}
                  onClick={() =>
                    change({
                      caption: current.caption === undefined ? caption : undefined,
                    })
                  }
                >
                  {current.caption !== undefined
                    ? `✓ Custom ${story ? "notes" : "caption"}`
                    : `+ Custom ${story ? "notes" : "caption"}`}
                </button>
              </div>
              {current.when !== undefined && (() => {
                const [whenDate = date, whenTime = time] = current.when.split("T");
                return (
                  <div className="pair">
                    <label>
                      Date
                      <DatePicker
                        value={whenDate}
                        onChange={(d) => change({ when: `${d}T${whenTime}` })}
                      />
                    </label>
                    <label>
                      Time
                      <TimePicker
                        value={whenTime}
                        onChange={(t) => change({ when: `${whenDate}T${t}` })}
                      />
                    </label>
                  </div>
                );
              })()}
              {current.caption !== undefined && (() => {
                const maxLen = story
                  ? 5000
                  : ({ x: 500, pinterest: 500, linkedin: 3000, instagram: 2200, facebook: 63206, youtube: 5000 }[a.network] ?? 5000);
                const over = current.caption.length > maxLen;
                return (
                  <div className="stack" style={{ gap: "4px" }}>
                    <textarea
                      rows={7}
                      style={{ minHeight: "155px", resize: "vertical", lineHeight: 1.5 }}
                      aria-label={a.name + " caption"}
                      placeholder={
                        story
                          ? `Custom notes for ${a.name}…`
                          : `Custom caption for ${a.name}…`
                      }
                      value={current.caption}
                      maxLength={63206}
                      onChange={(e) => change({ caption: e.target.value })}
                    />
                    <small className={over ? "err" : ""} style={{ textAlign: "right" }}>
                      {current.caption.length} / {maxLen}
                    </small>
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
    </details>
  );
}
