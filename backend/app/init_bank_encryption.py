"""Create a local encryption key with python -m app.init_bank_encryption."""

from pathlib import Path

from cryptography.fernet import Fernet
from dotenv import dotenv_values, set_key


def initialize_key(env_file: Path) -> bool:
    # Reuse an existing key so previously encrypted bank tokens remain readable.
    existing = (dotenv_values(env_file).get('BANK_TOKEN_ENCRYPTION_KEY') or '').strip()
    if existing:
        key = existing.encode('ascii')
        created = False
    else:
        key = Fernet.generate_key()
        created = True

    cipher = Fernet(key)
    # Verify encryption and decryption using a dummy value before saving the key.
    sample = b'our-finance-encryption-check'
    if cipher.decrypt(cipher.encrypt(sample)) != sample:
        raise ValueError('Encryption verification failed.')

    if created:
        set_key(str(env_file), 'BANK_TOKEN_ENCRYPTION_KEY', key.decode('ascii'))
    # Limit the local credentials file to the current macOS user.
    env_file.chmod(0o600)
    return created


def main() -> int:
    env_file = Path(__file__).resolve().parents[1] / '.env'
    try:
        created = initialize_key(env_file)
    except (ValueError, UnicodeError):
        print('The existing encryption key is invalid. Review BANK_TOKEN_ENCRYPTION_KEY in backend/.env.')
        return 1
    except OSError:
        print('Could not save backend/.env. Check that the file is writable and try again.')
        return 1

    print('Encryption key created in backend/.env.' if created else 'Existing encryption key verified.')
    print('Encryption and decryption check passed.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
