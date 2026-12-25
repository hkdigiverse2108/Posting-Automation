import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
VENV_DIR = BACKEND / ".venv"


def read_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        values[k.strip()] = v.strip().strip('"').strip("'")
    return values


def venv_python() -> Path:
    if os.name == "nt":
        return VENV_DIR / "Scripts" / "python.exe"
    return VENV_DIR / "bin" / "python"


def npm_cmd() -> str:
    return "npm.cmd" if os.name == "nt" else "npm"


def is_port_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def ensure_backend():
    py = venv_python()
    if not py.exists():
        print("[start] Creating Python virtual environment in backend/.venv ...")
        subprocess.run([sys.executable, "-m", "venv", str(VENV_DIR)], check=True)
    check = subprocess.run(
        [str(py), "-c", "import fastapi, uvicorn, pymongo, redis, jwt, httpx, cryptography"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if check.returncode != 0:
        print("[start] Installing backend dependencies from requirements.txt ...")
        subprocess.run([str(py), "-m", "pip", "install", "-r", "requirements.txt"], cwd=str(BACKEND), check=True)


def ensure_frontend():
    npm = shutil.which(npm_cmd()) or npm_cmd()
    if not (FRONTEND / "node_modules").exists():
        print("[start] Installing frontend npm dependencies ...")
        subprocess.run([npm, "ci"], cwd=str(FRONTEND), check=True)
    print("[start] Building frontend production bundle (npm run build) ...")
    subprocess.run([npm, "run", "build"], cwd=str(FRONTEND), check=True)


def wait_for_health(url: str, proc: subprocess.Popen, timeout_s: int = 30) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        if proc.poll() is not None:
            return False
        try:
            with urllib.request.urlopen(url, timeout=2) as res:
                if res.status == 200 and proc.poll() is None:
                    return True
        except Exception:
            time.sleep(0.5)
    return False


def kill_tree(proc: subprocess.Popen):
    if proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    else:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()


def main():
    backend_env = read_env_file(BACKEND / ".env")
    frontend_env = read_env_file(FRONTEND / ".env")

    backend_port = backend_env.get("BACKEND_PORT") or os.getenv("BACKEND_PORT") or "8000"
    frontend_port = frontend_env.get("FRONTEND_PORT") or os.getenv("FRONTEND_PORT") or "5173"

    for label, port_str in (("Backend", backend_port), ("Frontend", frontend_port)):
        if is_port_open(int(port_str)):
            print(
                f"[start] ERROR: {label} port {port_str} is already in use. Stop the existing process first.",
                file=sys.stderr,
            )
            sys.exit(1)

    ensure_backend()
    ensure_frontend()

    py = venv_python()
    npm = shutil.which(npm_cmd()) or npm_cmd()

    child_env = os.environ.copy()
    child_env["BACKEND_PORT"] = backend_port
    child_env["FRONTEND_PORT"] = frontend_port
    if "BACKEND_URL" not in child_env and "BACKEND_URL" not in frontend_env:
        child_env["BACKEND_URL"] = f"http://127.0.0.1:{backend_port}"

    print(f"[start] Starting FastAPI backend + background worker on http://127.0.0.1:{backend_port} ...")
    api_proc = subprocess.Popen(
        [
            str(py),
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(backend_port),
            "--workers",
            "1",
            "--no-access-log",
        ],
        cwd=str(BACKEND),
        env=child_env,
    )

    if not wait_for_health(f"http://127.0.0.1:{backend_port}/health", api_proc, timeout_s=30):
        kill_tree(api_proc)
        print("[start] ERROR: Backend failed to become healthy.", file=sys.stderr)
        sys.exit(1)

    print(f"[start] Starting frontend production server on http://localhost:{frontend_port} ...")
    web_proc = subprocess.Popen(
        [npm, "run", "preview", "--", "--host", "127.0.0.1", "--port", str(frontend_port)],
        cwd=str(FRONTEND),
        env=child_env,
    )

    if not wait_for_health(f"http://127.0.0.1:{frontend_port}/", web_proc, timeout_s=20):
        kill_tree(web_proc)
        kill_tree(api_proc)
        print("[start] ERROR: Frontend failed to start.", file=sys.stderr)
        sys.exit(1)

    print("\n[start] Planner is running in production build mode:")
    print(f"  - Web UI: http://localhost:{frontend_port}")
    print(f"  - API:    http://127.0.0.1:{backend_port}/health")
    print("Press Ctrl+C to stop both servers.\n")

    def shutdown(_signum=None, _frame=None):
        print("\n[start] Shutting down...")
        kill_tree(web_proc)
        kill_tree(api_proc)
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, shutdown)

    while True:
        if api_proc.poll() is not None:
            print("[start] Backend exited unexpectedly.", file=sys.stderr)
            shutdown()
        if web_proc.poll() is not None:
            print("[start] Frontend exited unexpectedly.", file=sys.stderr)
            shutdown()
        time.sleep(1)


if __name__ == "__main__":
    main()
