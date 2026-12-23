import { CalendarCheck, ArrowRight, X } from "lucide-react";
import { useState } from "react";
import { iso } from "../common/date";
import type { Scope } from "../types";
import Composer, { type Entry } from "../modules/social/Composer";
import Library from "../modules/social/Library";
import { kindOf, nameOf, when } from "../modules/social/fileTools";

export default function MediaPage({
  scope,
  setScope,
  jump,
}: {
  jump: (due: number) => void;
  scope: Scope;
  setScope: (s: Scope) => void;
}) {
  const [recent, remember] = useState<number>();
  const [entry, set] = useState<Entry>(),
    [version, bump] = useState(0);
  return (
    <>
      {!!recent && (
        <div className="bar recent-post">
          <span className="inline">
            <CalendarCheck />
            Saved for {when(recent, true)}
          </span>
          <span className="inline">
            <button className="link" onClick={() => jump(recent)}>
              View in calendar
              <ArrowRight />
            </button>
            <button
              className="icon"
              aria-label="Dismiss"
              onClick={() => remember(undefined)}
            >
              <X />
            </button>
          </span>
        </div>
      )}
      <Library
        scope={scope}
        setScope={setScope}
        refresh={version}
        openPost={(post) =>
          set({ date: iso(new Date(post.due * 1000)), post, view: true })
        }
        reuse={(a) =>
          set({
            date: iso(new Date()),
            asset: a,
            kind: kindOf(a),
            title: nameOf(a).slice(0, 100),
          })
        }
      />
      {entry && (
        <Composer
          entry={entry}
          scope={scope}
          close={() => set(undefined)}
          saved={(due) => {
            remember(due);
            set(undefined);
            bump((v) => v + 1);
          }}
        />
      )}
    </>
  );
}
