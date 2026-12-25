import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || "An unexpected interface error occurred.",
    };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error captured in state for user recovery UI.
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
          }}
        >
          <div className="card" style={{ maxWidth: "420px", padding: "24px" }}>
            <h2 style={{ marginBottom: "8px" }}>Something went wrong</h2>
            <p style={{ marginBottom: "16px", opacity: 0.8 }}>{this.state.message}</p>
            <div className="row" style={{ gap: "10px" }}>
              <button
                type="button"
                className="dark"
                onClick={() => window.location.reload()}
              >
                Reload page
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: "" })}
              >
                Try again
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
