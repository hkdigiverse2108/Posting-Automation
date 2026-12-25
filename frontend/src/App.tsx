import { useEffect, useState } from "react";
import { AuthProvider } from "./context/AuthContext";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import AppRoutes from "./routes/AppRoutes";

function OfflineBanner() {
  const [offline, setOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  if (!offline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        bottom: "16px",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 9999,
        background: "#991b1b",
        color: "#ffffff",
        padding: "8px 16px",
        borderRadius: "999px",
        fontSize: "13px",
        fontWeight: 600,
        boxShadow: "0 8px 24px rgba(0,0,0,0.2)",
      }}
    >
      You are offline. Changes will not be saved until connection is restored.
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <OfflineBanner />
        <AppRoutes />
      </AuthProvider>
    </ErrorBoundary>
  );
}
