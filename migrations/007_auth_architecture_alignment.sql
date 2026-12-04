
-- ============================================================
-- SWEET EDGE VENDOR PLATFORM
-- MIGRATION 007: AUTHENTICATION ARCHITECTURE ALIGNMENT
-- ============================================================
--
-- Canonical identity:
--   platform_accounts = platform admins and vendor employees
--   delivery_drivers  = internal Sweet Edge drivers
--
-- Existing vendor_users authentication additions from
-- Migration 005 are retained for compatibility but are not
-- the canonical authentication system.
--
-- Existing migrations and records are preserved.
-- ============================================================


-- ------------------------------------------------------------
-- 1. PLATFORM ACCOUNT SECURITY
-- ------------------------------------------------------------

ALTER TABLE platform_accounts
ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE platform_accounts
ADD COLUMN locked_until TEXT;

ALTER TABLE platform_accounts
ADD COLUMN last_password_changed_at TEXT;

ALTER TABLE platform_accounts
ADD COLUMN mfa_secret_ciphertext TEXT;

ALTER TABLE platform_accounts
ADD COLUMN mfa_enabled_at TEXT;


CREATE INDEX IF NOT EXISTS idx_platform_accounts_email_status
ON platform_accounts(email, account_status);

CREATE INDEX IF NOT EXISTS idx_platform_accounts_lockout
ON platform_accounts(locked_until);


-- ------------------------------------------------------------
-- 2. PLATFORM SESSION SECURITY
-- ------------------------------------------------------------

ALTER TABLE platform_sessions
ADD COLUMN revoked_at TEXT;

ALTER TABLE platform_sessions
ADD COLUMN ip_hash TEXT;

ALTER TABLE platform_sessions
ADD COLUMN user_agent TEXT;

ALTER TABLE platform_sessions
ADD COLUMN last_reauthenticated_at TEXT;


CREATE INDEX IF NOT EXISTS idx_platform_sessions_revoked
ON platform_sessions(revoked_at);

CREATE INDEX IF NOT EXISTS idx_platform_sessions_active
ON platform_sessions(account_id, expires_at, revoked_at);


-- ------------------------------------------------------------
-- 3. LOGIN ATTEMPT NETWORK TRACKING
-- ------------------------------------------------------------

ALTER TABLE platform_login_attempts
ADD COLUMN ip_hash TEXT;


CREATE INDEX IF NOT EXISTS idx_platform_login_ip_time
ON platform_login_attempts(ip_hash, attempted_at);


-- ------------------------------------------------------------
-- 4. MFA RECOVERY CODES
-- ------------------------------------------------------------
-- Each recovery code is individually hashed.
-- Codes must be single-use.

CREATE TABLE IF NOT EXISTS platform_mfa_recovery_codes (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    used_at TEXT,

    FOREIGN KEY (account_id)
        REFERENCES platform_accounts(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_platform_mfa_recovery_account
ON platform_mfa_recovery_codes(account_id);


-- ------------------------------------------------------------
-- 5. AUDIT LOG IDENTITY ALIGNMENT
-- ------------------------------------------------------------
-- Preserve actor_user_id for existing vendor_users records.
-- New platform activity uses actor_platform_account_id.

ALTER TABLE vendor_audit_log
ADD COLUMN actor_platform_account_id TEXT
REFERENCES platform_accounts(id)
ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_vendor_audit_platform_actor
ON vendor_audit_log(actor_platform_account_id, created_at);


-- ------------------------------------------------------------
-- 6. DELIVERY ASSIGNMENT IDENTITY ALIGNMENT
-- ------------------------------------------------------------
-- Preserve assigned_by_user_id for historical compatibility.
-- New assignments use assigned_by_platform_account_id.

ALTER TABLE delivery_assignments
ADD COLUMN assigned_by_platform_account_id TEXT
REFERENCES platform_accounts(id)
ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_assignments_platform_actor
ON delivery_assignments(assigned_by_platform_account_id);


-- ------------------------------------------------------------
-- 7. DELIVERY STATUS EVENT IDENTITY ALIGNMENT
-- ------------------------------------------------------------
-- Preserve actor_user_id for existing records.
-- New platform events use actor_platform_account_id.

ALTER TABLE delivery_status_events
ADD COLUMN actor_platform_account_id TEXT
REFERENCES platform_accounts(id)
ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_events_platform_actor
ON delivery_status_events(actor_platform_account_id);


-- ------------------------------------------------------------
-- 8. DELIVERY NOTIFICATION IDENTITY ALIGNMENT
-- ------------------------------------------------------------
-- Preserve recipient_user_id for compatibility.
-- New vendor/admin notifications use recipient_platform_account_id.

ALTER TABLE delivery_notifications
ADD COLUMN recipient_platform_account_id TEXT
REFERENCES platform_accounts(id)
ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_delivery_notifications_platform_recipient
ON delivery_notifications(recipient_platform_account_id, notification_status);


-- ============================================================
-- END MIGRATION 007
-- ============================================================
