import { useState, useEffect } from "react";
import { api } from "../../services/api";
import type { Task } from "../../types";

export default function useTasks() {
  const [tasks, set] = useState<Task[]>([]);
  const load = () => api<Task[]>("/tasks").then(set);
  useEffect(() => {
    load();
  }, []);
  return [tasks, load] as const;
}
