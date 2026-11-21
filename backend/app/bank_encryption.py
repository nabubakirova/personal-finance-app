"""Load the backend key used to encrypt and decrypt saved bank access tokens."""

import os
from pathlib import Path

from cryptography.fernet import Fernet
from dotenv import load_dotenv


def load_bank_cipher() -> Fernet:
    # Load the same backend .env used by our Plaid connection exercises.
    load_dotenv(Path(__file__).resolve().parents[1] / '.env')
    key = os.getenv('BANK_TOKEN_ENCRYPTION_KEY', '').strip()
    if not key:
        raise ValueError('Run python -m app.init_bank_encryption to configure bank token encryption.')
    try:
        return Fernet(key.encode('ascii'))
    except (ValueError, UnicodeError):
        # Keep the key itself out of error messages.
        raise ValueError('BANK_TOKEN_ENCRYPTION_KEY is invalid. Review your backend configuration.') from None
