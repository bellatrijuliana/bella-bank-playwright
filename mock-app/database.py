"""
database.py — Bella Bank Mock App
SQLite database setup and helper functions.
"""

import sqlite3
import os
import uuid
from datetime import datetime

DB_PATH = os.path.join(os.path.dirname(__file__), "bella_bank.db")


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    conn = get_connection()

    conn.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
            full_name       TEXT NOT NULL,
            email           TEXT NOT NULL UNIQUE,
            phone           TEXT NOT NULL UNIQUE,
            password_hash   TEXT NOT NULL,
            pin             TEXT,
            kyc_status      TEXT DEFAULT 'pending',
            kyc_id_number   TEXT,
            kyc_id_type     TEXT DEFAULT 'ktp',
            is_verified     INTEGER DEFAULT 0,
            is_active       INTEGER DEFAULT 1,
            failed_attempts INTEGER DEFAULT 0,
            locked_until    TIMESTAMP,
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS wallets (
            id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
            user_id     TEXT NOT NULL REFERENCES users(id),
            balance     REAL DEFAULT 0.0,
            currency    TEXT DEFAULT 'IDR',
            account_no  TEXT NOT NULL UNIQUE,
            is_frozen   INTEGER DEFAULT 0,
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS transactions (
            id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
            sender_id       TEXT REFERENCES users(id),
            receiver_id     TEXT REFERENCES users(id),
            amount          REAL NOT NULL,
            type            TEXT NOT NULL,
            status          TEXT DEFAULT 'success',
            description     TEXT,
            reference_no    TEXT UNIQUE,
            balance_before  REAL,
            balance_after   REAL,
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS otp_codes (
            id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
            user_id     TEXT NOT NULL REFERENCES users(id),
            code        TEXT NOT NULL,
            purpose     TEXT NOT NULL,
            is_used     INTEGER DEFAULT 0,
            expires_at  TIMESTAMP NOT NULL,
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS sessions (
            id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
            user_id     TEXT NOT NULL REFERENCES users(id),
            token       TEXT NOT NULL UNIQUE,
            expires_at  TIMESTAMP NOT NULL,
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)

    conn.commit()
    conn.close()
    print("✅ Database initialized.")


def generate_account_no() -> str:
    """Generate a unique 10-digit account number."""
    import random
    while True:
        no = "88" + "".join([str(random.randint(0, 9)) for _ in range(8)])
        conn = get_connection()
        exists = conn.execute(
            "SELECT id FROM wallets WHERE account_no = ?", (no,)
        ).fetchone()
        conn.close()
        if not exists:
            return no


def generate_reference_no() -> str:
    return "TRX" + datetime.now().strftime("%Y%m%d%H%M%S") + str(uuid.uuid4().hex[:6].upper())


if __name__ == "__main__":
    init_db()