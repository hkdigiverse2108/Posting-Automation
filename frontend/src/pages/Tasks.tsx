import { useState, type FormEvent } from "react";
import useTasks from "../modules/tasks/useTasks";
import { iso } from "../common/date";
import { api } from "../services/api";
import { form } from "../common/form";

export default function Tasks({ canEdit }: { canEdit: boolean }) {
  const [tasks, load] = useTasks(),
    [month, setMonth] = useState(new Date()),
    [day, setDay] = useState(iso(new Date()));
  const y = month.getFullYear(),
    m = month.getMonth(),
    pad = (new Date(y, m, 1).getDay() + 6) % 7;
  const cells = Array.from(
    { length: 42 },
    (_, i) => new Date(y, m, i - pad + 1),
  );
  const add = async (e: FormEvent<HTMLFormElement>) => {
    const el = e.currentTarget;
    await api("/tasks", "POST", { ...form(e), date: day });
    el.reset();
    load();
  };
  return (
    <div className="cal">
      <div className="card">
        <div className="head">
          <h2>
            {month.toLocaleString("en", { month: "long", year: "numeric" })}
          </h2>
          <div className="row">
            <button
              className="chip"
              onClick={() => setMonth(new Date(y, m - 1))}
            >
              Previous
            </button>
            <button
              className="chip on"
              onClick={() => {
                setMonth(new Date());
                setDay(iso(new Date()));
              }}
            >
              Today
            </button>
            <button
              className="chip"
              onClick={() => setMonth(new Date(y, m + 1))}
            >
              Next
            </button>
          </div>
        </div>
        <div className="grid">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {cells.map((d) => {
            const k = iso(d),
              list = tasks.filter((t) => t.date === k);
            return (
              <button
                key={k}
                onClick={() => setDay(k)}
                className={`day ${d.getMonth() !== m ? "dim" : ""} ${k === day ? "sel" : ""}`}
              >
                <b className={k === iso(new Date()) ? "today" : ""}>
                  {d.getDate()}
                </b>
                {list.slice(0, 2).map((t) => (
                  <span key={t.id} className={t.done ? "done" : ""}>
                    {t.title}
                  </span>
                ))}
                {list.length > 2 && <em>+{list.length - 2}</em>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="card">
        <h2>Schedule</h2>
        <p>{new Date(day + "T00:00").toDateString()}</p>
        {canEdit && (
          <form onSubmit={add} className="add">
            <input name="title" placeholder="Task name" required />
            <input name="time" type="time" defaultValue="09:00" required />
            <button className="dark">Add task</button>
          </form>
        )}
        {tasks
          .filter((t) => t.date === day)
          .map((t, i) => (
            <div key={t.id} className={`event ${["y", "g", "t"][i % 3]}`}>
              <span className={t.done ? "done" : ""}>{t.title}</span>
              <small>{t.time}</small>
              {canEdit && (
                <div className="row">
                  <button
                    className="chip"
                    onClick={() =>
                      api("/tasks/" + t.id, "PUT", {
                        ...t,
                        done: !t.done,
                      }).then(load)
                    }
                  >
                    {t.done ? "Reopen" : "Mark done"}
                  </button>
                  <button
                    className="chip"
                    onClick={() => api("/tasks/" + t.id, "DELETE").then(load)}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))}
        {!tasks.some((t) => t.date === day) && (
          <p>Nothing planned for this day.</p>
        )}
      </div>
    </div>
  );
}
