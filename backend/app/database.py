"""Direct PostgreSQL connections for backend banking operations."""

import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv


def connect_database() -> psycopg.Connection:
    load_dotenv(Path(__file__).resolve().parents[1] / '.env')
    url = os.getenv('DATABASE_URL', '').strip()
    if not url:
        raise ValueError('Set DATABASE_URL in backend/.env.')
    # A timeout keeps a stopped local database from leaving the check hanging.
    return psycopg.connect(url, connect_timeout=10)
