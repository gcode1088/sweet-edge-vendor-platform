-- ============================================================
-- SWEET EDGE VENDOR PLATFORM
-- MIGRATION 004: AUTHENTICATION AND ACCOUNT SECURITY
-- ============================================================

-- Existing vendor_users table remains the identity source
-- for platform administrators and vendor employees.

ALTER TABLE vendor_users ADD COLUMN password_hash TEXT;
ALTER TABLE vendor_users ADD COLUMN password_salt TEXT;
ALTER TABLE vendor_users ADD COLUMN mfa_secret_ciphertext TEXT;
ALTER TABLE vendor_users ADD COLUMN mfa_enabled_at TEXT;
ALTER TABLE vendor_users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vendor_users ADD COLUMN locked_until TEXT;
ALTER TABLE vendor_users ADD COLUMN last_password_changed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_vendor_users_email_status
ON vendor_users(email, account_status);

-- Authenticated sessions. Only a hash of the session token
-- is stored; the raw token is returned once to the client.

CREATE TABLE IF NOT EXISTS vendor_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT,
    revoked_at TEXT,
    ip_hash TEXT,
    user_agent TEXT,

    FOREIGN KEY (user_id)
        REFERENCES vendor_users(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vendor_sessions_user
ON vendor_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_vendor_sessions_expiry
ON vendor_sessions(expires_at);

CREATE INDEX IF NOT EXISTS idx_vendor_sessions_token
ON vendor_sessions(token_hash);

-- Login attempts support account and network-based throttling.

CREATE TABLE IF NOT EXISTS vendor_login_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email_normalized TEXT NOT NULL,
    ip_hash TEXT,
    was_successful INTEGER NOT NULL DEFAULT 0
        CHECK (was_successful IN (0, 1)),
    attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_vendor_login_email_time
ON vendor_login_attempts(email_normalized, attempted_at);

CREATE INDEX IF NOT EXISTS idx_vendor_login_ip_time
ON vendor_login_attempts(ip_hash, attempted_at);

-- Password reset tokens are single-use and stored hashed.

CREATE TABLE IF NOT EXISTS vendor_password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    used_at TEXT,

    FOREIGN KEY (user_id)
        REFERENCES vendor_users(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vendor_password_reset_user
ON vendor_password_reset_tokens(user_id);

-- MFA recovery codes are individually hashed and single-use.

CREATE TABLE IF NOT EXISTS vendor_mfa_recovery_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    used_at TEXT,

    FOREIGN KEY (user_id)
        REFERENCES vendor_users(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vendor_mfa_recovery_user
ON vendor_mfa_recovery_codes(user_id);

-- ============================================================
-- END MIGRATION 004
-- ============================================================
