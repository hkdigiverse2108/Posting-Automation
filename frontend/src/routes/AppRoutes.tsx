import { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import Sidebar, { Page, pages } from "../components/layout/Sidebar";
import Login from "../pages/Login";
import Dashboard from "../pages/Dashboard";
import SubAdmins from "../pages/SubAdmins";
import Profile from "../pages/Profile";
import Logs from "../pages/Logs";
import HrmsSync from "../pages/HrmsSync";
import CalendarPage from "../pages/CalendarPage";
import Tasks from "../pages/Tasks";
import MediaPage from "../pages/MediaPage";
import Accounts from "../modules/social/Accounts";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { Hub, Brand } from "../modules/social/ui";
import type { Workspace } from "../types";

export default function AppRoutes() {
  const { user, setUser } = useAuth();
  return user ? <WorkspacePage key={user.id} /> : <Login onLogin={setUser} />;
}
const pageToPath = (p: Page) => (p === "calendar" ? "/" : `/${p}`);
const pageFromPath = (pathname: string, allowed: Page[]): Page | undefined => {
  const slug = pathname.replace(/^\/+|\/+$/g, "") as Page;
  if (slug && allowed.includes(slug)) return slug;
  return allowed[0];
};

function WorkspacePage() {
  const { user } = useAuth();
  const modules = Array.isArray(user?.modules) ? user.modules : [];
  const owner = user?.role === "admin",
    edit = modules.includes("publish"),
    canView = edit || modules.includes("calendar");
  const allowed = (Object.keys(pages) as Page[]).filter((k) => {
    if (owner) return true;
    if (k === "team") return false;
    if (k === "calendar") return canView;
    return modules.includes(k);
  });
  const [target, jump] = useState<number>();
  const [page, go] = useState<Page | undefined>(() =>
    pageFromPath(window.location.pathname, allowed),
  ),
    [scope, setScope] = useState({ company: 0, account: 0 }),
    [w, set] = useState<Workspace>({
      companies: [],
      accounts: [],
      live: false,
      limit: 250,
      ready: [],
      callback: "",
    });
  const [ready, loaded] = useState(!canView),
    [drawer, open] = useState(false),
    [account, manage] = useState<number | null>(null),
    [inviteMode, setInviteMode] = useState(false),
    [notice, notify] = useState(""),
    [pick, choose] = useState(""),
    [error, err] = useState("");
  const reload = () =>
    api<Workspace>("/workspace")
      .then((data) => {
        set(data);
        setScope((prev) =>
          (prev.company &&
            !data.companies.some((g) => g.id === prev.company)) ||
          (prev.account && !data.accounts.some((a) => a.id === prev.account))
            ? { company: 0, account: 0 }
            : prev,
        );
        loaded(true);
        err("");
      })
      .catch((e) => err(e.message));
  useEffect(() => {
    if (canView) reload();
    const query = new URLSearchParams(location.search);
    if (query.get("select")) {
      choose(query.get("select")!);
      manage(0);
    }
    if (query.get("connected")) {
      const name = query.get("name");
      notify(name ? `${name} connected successfully` : "Channel connected successfully");
    }
    const connStatus = query.get("connection");
    const connReason = query.get("reason");
    if (connStatus === "empty") {
      notify(
        "No pages or accounts found. Make sure you granted Page/Channel permissions and selected at least one.",
      );
    } else if (connStatus) {
      notify(
        connReason
          ? `Connection failed: ${connReason}`
          : "Connection unsuccessful. Check permissions, app configuration and available accounts.",
      );
    }
    if (location.search) history.replaceState(null, "", location.pathname);
  }, []);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => notify(""), 4600);
      return () => clearTimeout(id);
    }
  }, [notice]);
  useEffect(() => {
    const onPop = () => go(pageFromPath(window.location.pathname, allowed));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [allowed.join(",")]);
  const change = (p: Page) => {
    if (p !== "calendar") jump(undefined);
    const nextPath = pageToPath(p);
    if (window.location.pathname !== nextPath) {
      history.pushState(null, "", nextPath);
    }
    go(p);
    open(false);
  };
  return (
    <Hub.Provider
      value={{
        w,
        edit,
        owner,
        notify,
        reload,
        manage: (i = 0, invite = false) => {
          open(false);
          setInviteMode(invite);
          manage(i);
        },
      }}
    >
      <div className={"shell " + (drawer ? "drawer" : "")}>
        {drawer && (
          <button
            className="scrim"
            aria-label="Dismiss navigation"
            onClick={() => open(false)}
          />
        )}
        <Sidebar
          {...{ page, allowed, scope, setScope, change }}
          close={() => open(false)}
        />
        <main>
          <div className="mobile bar mobilebar">
            <button
              className="icon"
              aria-label="Open menu"
              onClick={() => open(true)}
            >
              <Menu />
            </button>
            <Brand />
          </div>
          {error && (
            <p className="err">
              {error} <button onClick={reload}>Retry</button>
            </p>
          )}
          {!ready && !error && (
            <div className="page" aria-busy="true" style={{ display: "grid", gap: "14px" }}>
              <div className="skeleton" style={{ height: "42px", width: "260px", borderRadius: "12px" }} />
              <div className="skeleton" style={{ height: "320px", borderRadius: "14px" }} />
            </div>
          )}
          {ready && (
            <div className="page" key={page}>
              {page === "calendar" && (
                <CalendarPage
                  initial={target}
                  scope={scope}
                  clear={() => setScope({ company: 0, account: 0 })}
                />
              )}
              {page === "media" && (
                <MediaPage
                  scope={scope}
                  setScope={setScope}
                  jump={(due) => {
                    setScope({ company: 0, account: 0 });
                    jump(due);
                    change("calendar");
                    window.scrollTo(0, 0);
                  }}
                />
              )}
              {page === "dashboard" && (
                <Dashboard scope={scope} setScope={setScope} />
              )}
              {page === "hrms" && <HrmsSync />}
              {page === "team" && <SubAdmins />}
              {page === "profile" && <Profile />}
              {page === "logs" && <Logs />}
              {!page && <p>Ask an administrator for module access.</p>}
            </div>
          )}
        </main>
      </div>
      {account !== null && (
        <Accounts
          initial={account}
          invite={inviteMode}
          pick={pick}
          close={() => {
            manage(null);
            setInviteMode(false);
            choose("");
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </Hub.Provider>
  );
}
