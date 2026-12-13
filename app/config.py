"""Environment configuration using Python's standard library."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    dotenv_path = BASE_DIR / ".env"
    if not dotenv_path.is_file():
        return
    for raw_line in dotenv_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip().lstrip("\ufeff")
        value = value.strip().strip("\"'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv()

DATABASE_PATH = Path(os.getenv("VERICHECK_DATABASE_PATH", BASE_DIR / "veric_check.db"))
CHECKPOINT_DATABASE_PATH = Path(os.getenv("VERICHECK_CHECKPOINT_DATABASE_PATH", BASE_DIR / "veric_check_checkpoints.db"))
WEBHOOK_URL = os.getenv("VERICHECK_WEBHOOK_URL", "").strip()
GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "").strip()
GOOGLE_MODEL = os.getenv("GOOGLE_MODEL", "gemini-2.5-flash")
CORS_ORIGINS = [origin.strip() for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if origin.strip()]
