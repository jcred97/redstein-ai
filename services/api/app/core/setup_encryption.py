import os

from cryptography.fernet import Fernet
from dotenv import set_key

from app.core.config import ROOT_DIR


if __name__ == "__main__":
    existing = os.getenv("PROVIDER_ENCRYPTION_KEY")
    if existing:
        Fernet(existing)
        print("Encryption is already configured.")
    else:
        set_key(ROOT_DIR / ".env", "PROVIDER_ENCRYPTION_KEY", Fernet.generate_key().decode())
        print("Configured local provider encryption.")
