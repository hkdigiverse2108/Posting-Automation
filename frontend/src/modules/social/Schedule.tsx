import { useState } from "react";
import { CalendarClock, SlidersHorizontal, Plus } from "lucide-react";
import { iso } from "../../common/date";
import { DatePicker, TimePicker } from "./DateTimePicker";
import { api } from "../../services/api";
import type { Account, Post } from "../../types";
import { Modal, Net, useHub, useJob, platforms, status } from "./ui";

export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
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
            <DatePicker value={date} onChange={change} />
          </label>
          <label>
            Time
            <TimePicker value={time} onChange={set} />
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
}: {
  accounts: Account[];
  values: Settings;
  update: (s: Settings) => void;
  date: string;
  time: string;
  caption: string;
  story: boolean;
}) {
  if (accounts.length < 2 && !accounts.some((a) => values[a.id])) return null;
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
        <small>
          Different times or captions create separate calendar posts. Each can
          be edited independently.
        </small>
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
                <label className="inline">
                  <input
                    type="checkbox"
                    checked={current.when !== undefined}
                    onChange={(e) =>
                      change({
                        when: e.target.checked ? date + "T" + time : undefined,
                      })
                    }
                  />
                  Custom time
                </label>
                <label className="inline">
                  <input
                    type="checkbox"
                    checked={current.caption !== undefined}
                    onChange={(e) =>
                      change({
                        caption: e.target.checked ? caption : undefined,
                      })
                    }
                  />
                  Custom {story ? "notes" : "caption"}
                </label>
              </div>
              {current.when !== undefined && (
                <input
                  aria-label={a.name + " date and time"}
                  type="datetime-local"
                  value={current.when}
                  onChange={(e) => change({ when: e.target.value })}
                />
              )}
              {current.caption !== undefined && (
                <textarea
                  rows={3}
                  aria-label={a.name + " caption"}
                  value={current.caption}
                  maxLength={5000}
                  onChange={(e) => change({ caption: e.target.value })}
                />
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}
