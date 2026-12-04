
-- =========================================================
-- SWEET EDGE VENDOR PLATFORM
-- MIGRATION 004: AUTHENTICATION AND SESSIONS
-- =========================================================

-- Separate login accounts keep authentication independent
-- from the existing vendor_users foundation table.

CREATE TABLE IF NOT EXISTS platform_accounts (
  id TEXT PRIMARY KEY,
  vendor_id TEXT,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  role TEXT NOT NULL
    CHECK (role IN ('platform_admin', 'vendor_admin', 'vendor_staff')),
  account_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (account_status IN ('pending', 'active', 'disabled')),
  email_verified_at TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (vendor_id)
    REFERENCES vendors(id)
    ON DELETE CASCADE,

  CHECK (
    (role = 'platform_admin' AND vendor_id IS NULL)
    OR
    (role IN ('vendor_admin', 'vendor_staff') AND vendor_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_platform_accounts_vendor
  ON platform_accounts(vendor_id);

CREATE INDEX IF NOT EXISTS idx_platform_accounts_status
  ON platform_accounts(account_status);


CREATE TABLE IF NOT EXISTS platform_sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (account_id)
    REFERENCES platform_accounts(id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_platform_sessions_account
  ON platform_sessions(account_id);

CREATE INDEX IF NOT EXISTS idx_platform_sessions_expiry
  ON platform_sessions(expires_at);


CREATE TABLE IF NOT EXISTS platform_login_attempts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  was_successful INTEGER NOT NULL DEFAULT 0
    CHECK (was_successful IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_platform_login_attempts_email_time
  ON platform_login_attempts(email, attempted_at);


-- Email verification and password reset tokens are stored hashed.
CREATE TABLE IF NOT EXISTS platform_account_tokens (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_type TEXT NOT NULL
    CHECK (token_type IN ('email_verification', 'password_reset')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (account_id)
    REFERENCES platform_accounts(id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_platform_account_tokens_account
  ON platform_account_tokens(account_id);
