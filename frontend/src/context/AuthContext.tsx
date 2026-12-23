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
  setUser: (u: User | null) => void;
  logout: () => void;
}
const Ctx = createContext<Auth>(null!);
export const useAuth = () => useContext(Ctx);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready)
      api<User>("/me")
        .then(setUser)
        .catch(() => setUser(null))
        .finally(() => setReady(true));
  }, []);
  const logout = async () => {
    await api("/logout", "POST");
    setUser(null);
  };
  return (
    <Ctx.Provider value={{ user, setUser, logout }}>
      {ready && children}
    </Ctx.Provider>
  );
}
