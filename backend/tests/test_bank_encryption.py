import pytest
from cryptography.fernet import Fernet, InvalidToken
from dotenv import dotenv_values

from app import bank_encryption
from app.init_bank_encryption import initialize_key


def test_initialization_preserves_credentials_and_reuses_key(tmp_path):
    env_file = tmp_path / '.env'
    env_file.write_text('PLAID_CLIENT_ID=test-id\nPLAID_SECRET=test-secret\n')
    assert initialize_key(env_file) is True
    first = dotenv_values(env_file)
    assert first['PLAID_CLIENT_ID'] == 'test-id'
    assert first['PLAID_SECRET'] == 'test-secret'
    assert initialize_key(env_file) is False
    assert dotenv_values(env_file)['BANK_TOKEN_ENCRYPTION_KEY'] == first['BANK_TOKEN_ENCRYPTION_KEY']
    assert env_file.stat().st_mode & 0o777 == 0o600


def test_invalid_existing_key_is_preserved(tmp_path):
    env_file = tmp_path / '.env'
    original = 'BANK_TOKEN_ENCRYPTION_KEY=invalid-key\n'
    env_file.write_text(original)
    with pytest.raises(ValueError):
        initialize_key(env_file)
    assert env_file.read_text() == original


def test_bank_cipher_round_trip_and_wrong_key(monkeypatch):
    monkeypatch.setattr(bank_encryption, 'load_dotenv', lambda path: None)
    monkeypatch.setenv('BANK_TOKEN_ENCRYPTION_KEY', Fernet.generate_key().decode())
    cipher = bank_encryption.load_bank_cipher()
    encrypted = cipher.encrypt(b'test-bank-access-token')
    assert b'test-bank-access-token' not in encrypted
    assert cipher.decrypt(encrypted) == b'test-bank-access-token'
    with pytest.raises(InvalidToken):
        Fernet(Fernet.generate_key()).decrypt(encrypted)


def test_missing_key_has_clear_message(monkeypatch):
    monkeypatch.setattr(bank_encryption, 'load_dotenv', lambda path: None)
    monkeypatch.delenv('BANK_TOKEN_ENCRYPTION_KEY', raising=False)
    with pytest.raises(ValueError, match='init_bank_encryption'):
        bank_encryption.load_bank_cipher()
