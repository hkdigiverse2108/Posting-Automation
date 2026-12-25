import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api } from "../services/api";
import type { User } from "../types";

interface Auth {
  user: User | null;
  needsSetup: boolean;
  setUser: (u: User | null) => void;
  clearSetup: () => void;
  logout: () => void;
}
const Ctx = createContext<Auth>(null!);
export const useAuth = () => useContext(Ctx);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [needsSetup, setNeedsSetup] = useState(false),
    [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready)
      api<User>("/me")
        .then((u) => setUser(u && Array.isArray(u.modules) ? u : null))
        .catch(async () => {
          setUser(null);
          try {
            const st = await api<{ needsSetup: boolean }>("/setup-status");
            setNeedsSetup(Boolean(st?.needsSetup));
          } catch {
            setNeedsSetup(false);
          }
        })
        .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener("planner:unauthorized", onExpired);
    return () => window.removeEventListener("planner:unauthorized", onExpired);
  }, []);
  const logout = async () => {
    try {
      await api("/logout", "POST");
    } catch {
      // Clear local session state even if offline.
    } finally {
      setUser(null);
    }
  };
  return (
    <Ctx.Provider
      value={{
        user,
        needsSetup,
        setUser,
        clearSetup: () => setNeedsSetup(false),
        logout,
      }}
    >
      {ready && children}
    </Ctx.Provider>
  );
}
