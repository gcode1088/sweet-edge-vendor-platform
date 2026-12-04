-- ============================================================
-- SWEET EDGE VENDOR PLATFORM
-- MIGRATION 005: DELIVERY OPERATIONS
-- ============================================================

-- Internal Sweet Edge drivers.
-- Drivers are not vendor users and cannot access vendor billing
-- or platform pricing administration.

CREATE TABLE IF NOT EXISTS delivery_drivers (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT,
    password_hash TEXT,
    password_salt TEXT,
    account_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            account_status IN (
                'pending',
                'active',
                'suspended',
                'inactive'
            )
        ),
    failed_login_count INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_delivery_drivers_status
ON delivery_drivers(account_status);

-- Driver sessions are separate from vendor sessions.

CREATE TABLE IF NOT EXISTS delivery_driver_sessions (
    id TEXT PRIMARY KEY,
    driver_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT,
    revoked_at TEXT,
    ip_hash TEXT,
    user_agent TEXT,

    FOREIGN KEY (driver_id)
        REFERENCES delivery_drivers(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_driver_sessions_driver
ON delivery_driver_sessions(driver_id);

CREATE INDEX IF NOT EXISTS idx_driver_sessions_expiry
ON delivery_driver_sessions(expires_at);

-- Vendor delivery requests.
-- Vendors request a time window; Sweet Edge confirms it.

CREATE TABLE IF NOT EXISTS delivery_requests (
    id TEXT PRIMARY KEY,
    delivery_number TEXT NOT NULL UNIQUE,

    vendor_id TEXT NOT NULL,
    wholesale_order_id TEXT NOT NULL UNIQUE,

    delivery_status TEXT NOT NULL DEFAULT 'requested'
        CHECK (
            delivery_status IN (
                'requested',
                'confirmed',
                'driver_assigned',
                'en_route',
                'delivered',
                'declined',
                'cancelled',
                'failed'
            )
        ),

    requested_start_at TEXT NOT NULL,
    requested_end_at TEXT NOT NULL,

    confirmed_start_at TEXT,
    confirmed_end_at TEXT,

    assigned_driver_id TEXT,

    delivery_address TEXT NOT NULL,
    delivery_address_2 TEXT,
    delivery_city TEXT NOT NULL,
    delivery_state TEXT NOT NULL,
    delivery_zip TEXT NOT NULL,

    delivery_instructions TEXT,
    vendor_contact_name TEXT,
    vendor_contact_phone TEXT,

    estimated_arrival_at TEXT,
    en_route_at TEXT,
    delivered_at TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (wholesale_order_id)
        REFERENCES wholesale_orders(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (assigned_driver_id)
        REFERENCES delivery_drivers(id)
        ON DELETE RESTRICT,

    CHECK (requested_end_at > requested_start_at),

    CHECK (
        confirmed_end_at IS NULL
        OR confirmed_start_at IS NULL
        OR confirmed_end_at > confirmed_start_at
    )
);

CREATE INDEX IF NOT EXISTS idx_delivery_requests_vendor
ON delivery_requests(vendor_id, created_at);

CREATE INDEX IF NOT EXISTS idx_delivery_requests_status
ON delivery_requests(delivery_status);

CREATE INDEX IF NOT EXISTS idx_delivery_requests_window
ON delivery_requests(confirmed_start_at, confirmed_end_at);

CREATE INDEX IF NOT EXISTS idx_delivery_requests_driver
ON delivery_requests(assigned_driver_id, delivery_status);

-- Assignment history preserves previous driver assignments.

CREATE TABLE IF NOT EXISTS delivery_assignments (
    id TEXT PRIMARY KEY,
    delivery_id TEXT NOT NULL,
    driver_id TEXT NOT NULL,
    assigned_by_user_id TEXT,
    assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    unassigned_at TEXT,
    assignment_notes TEXT,

    FOREIGN KEY (delivery_id)
        REFERENCES delivery_requests(id)
        ON DELETE CASCADE,

    FOREIGN KEY (driver_id)
        REFERENCES delivery_drivers(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (assigned_by_user_id)
        REFERENCES vendor_users(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_assignments_delivery
ON delivery_assignments(delivery_id);

CREATE INDEX IF NOT EXISTS idx_delivery_assignments_driver
ON delivery_assignments(driver_id, assigned_at);

-- Immutable-style status history.
-- Updates are performed by inserting new events, not rewriting history.

CREATE TABLE IF NOT EXISTS delivery_status_events (
    id TEXT PRIMARY KEY,
    delivery_id TEXT NOT NULL,
    previous_status TEXT,
    new_status TEXT NOT NULL,
    actor_user_id TEXT,
    actor_driver_id TEXT,
    event_note TEXT,
    estimated_arrival_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (delivery_id)
        REFERENCES delivery_requests(id)
        ON DELETE CASCADE,

    FOREIGN KEY (actor_user_id)
        REFERENCES vendor_users(id)
        ON DELETE SET NULL,

    FOREIGN KEY (actor_driver_id)
        REFERENCES delivery_drivers(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_events_delivery
ON delivery_status_events(delivery_id, created_at);

-- Proof of delivery.
-- object_key points to a private Cloudflare R2 object.
-- Never store public photo URLs here.

CREATE TABLE IF NOT EXISTS delivery_proofs (
    id TEXT PRIMARY KEY,
    delivery_id TEXT NOT NULL,
    driver_id TEXT NOT NULL,
    object_key TEXT NOT NULL,
    content_type TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    delivery_note TEXT,
    captured_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (delivery_id)
        REFERENCES delivery_requests(id)
        ON DELETE CASCADE,

    FOREIGN KEY (driver_id)
        REFERENCES delivery_drivers(id)
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_delivery_proofs_delivery
ON delivery_proofs(delivery_id);

-- Notification queue/history.
-- Actual email/SMS delivery requires a configured provider.

CREATE TABLE IF NOT EXISTS delivery_notifications (
    id TEXT PRIMARY KEY,
    delivery_id TEXT NOT NULL,
    recipient_user_id TEXT,
    recipient_driver_id TEXT,
    notification_type TEXT NOT NULL,
    delivery_channel TEXT NOT NULL DEFAULT 'in_app'
        CHECK (
            delivery_channel IN (
                'in_app',
                'email',
                'sms'
            )
        ),
    notification_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            notification_status IN (
                'pending',
                'sent',
                'failed'
            )
        ),
    message TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sent_at TEXT,

    FOREIGN KEY (delivery_id)
        REFERENCES delivery_requests(id)
        ON DELETE CASCADE,

    FOREIGN KEY (recipient_user_id)
        REFERENCES vendor_users(id)
        ON DELETE CASCADE,

    FOREIGN KEY (recipient_driver_id)
        REFERENCES delivery_drivers(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_delivery_notifications_status
ON delivery_notifications(notification_status, created_at);

-- ============================================================
-- END MIGRATION 005
-- ============================================================
