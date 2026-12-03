
-- ============================================================
-- SWEET EDGE VENDOR PLATFORM
-- MIGRATION 001: VENDOR BUSINESS FOUNDATION
--
-- Architecture:
-- Sweet Edge = Central Platform Administrator
-- Vendors = Independent businesses with isolated access
--
-- Existing customer order/payment tables remain untouched.
-- Database: Cloudflare D1 Sandbox
-- ============================================================

-- ------------------------------------------------------------
-- 1. VENDORS
-- Central registry of businesses using Sweet Edge.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS vendors (
    id TEXT PRIMARY KEY,

    business_name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,

    primary_contact TEXT,
    email TEXT,
    phone TEXT,
    website TEXT,

    business_type TEXT NOT NULL DEFAULT 'other'
        CHECK (
            business_type IN (
                'winery',
                'brewery',
                'coffee_shop',
                'restaurant',
                'retailer',
                'other'
            )
        ),

    billing_address TEXT,
    billing_city TEXT,
    billing_state TEXT,
    billing_zip TEXT,

    account_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            account_status IN (
                'pending',
                'active',
                'suspended',
                'inactive'
            )
        ),

    contract_start TEXT,
    contract_end TEXT,

    notes TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_vendors_status
ON vendors(account_status);

CREATE INDEX IF NOT EXISTS idx_vendors_business_type
ON vendors(business_type);


-- ------------------------------------------------------------
-- 2. VENDOR USERS
-- Controls access to the vendor platform.
--
-- Authentication credentials are handled separately.
-- auth_subject references the trusted authentication identity.
--
-- platform_admin = Sweet Edge administration
-- vendor_admin = Vendor owner/manager
-- vendor_staff = Vendor employee
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS vendor_users (
    id TEXT PRIMARY KEY,

    vendor_id TEXT,

    auth_subject TEXT NOT NULL UNIQUE,

    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,

    role TEXT NOT NULL
        CHECK (
            role IN (
                'platform_admin',
                'vendor_admin',
                'vendor_staff'
            )
        ),

    account_status TEXT NOT NULL DEFAULT 'active'
        CHECK (
            account_status IN (
                'active',
                'suspended',
                'inactive'
            )
        ),

    last_login_at TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE RESTRICT,

    CHECK (
        (role = 'platform_admin' AND vendor_id IS NULL)
        OR
        (role IN ('vendor_admin', 'vendor_staff')
            AND vendor_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_vendor_users_vendor
ON vendor_users(vendor_id);

CREATE INDEX IF NOT EXISTS idx_vendor_users_status
ON vendor_users(account_status);


-- ------------------------------------------------------------
-- 3. VENDOR AGREEMENTS
-- Stores business agreements, commissions and contract terms.
-- Multiple agreements can exist for each vendor.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS vendor_agreements (
    id TEXT PRIMARY KEY,

    vendor_id TEXT NOT NULL,

    agreement_name TEXT NOT NULL,

    agreement_type TEXT NOT NULL DEFAULT 'standard',

    commission_rate REAL NOT NULL DEFAULT 0
        CHECK (commission_rate >= 0 AND commission_rate <= 100),

    payment_terms TEXT NOT NULL DEFAULT 'NET_30',

    agreement_status TEXT NOT NULL DEFAULT 'draft'
        CHECK (
            agreement_status IN (
                'draft',
                'pending_signature',
                'active',
                'expired',
                'terminated'
            )
        ),

    effective_date TEXT,
    expiration_date TEXT,

    agreement_document_url TEXT,

    notes TEXT,

    created_by TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (created_by)
        REFERENCES vendor_users(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_vendor_agreements_vendor
ON vendor_agreements(vendor_id);

CREATE INDEX IF NOT EXISTS idx_vendor_agreements_status
ON vendor_agreements(agreement_status);


-- ------------------------------------------------------------
-- 4. VENDOR ORDER LINKS
-- Connects existing Sweet Edge orders to vendor accounts.
--
-- Existing orders table is NOT modified.
-- One order is assigned to one vendor in this initial version.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS vendor_order_links (
    id TEXT PRIMARY KEY,

    vendor_id TEXT NOT NULL,

    order_id INTEGER NOT NULL UNIQUE,

    vendor_order_status TEXT NOT NULL DEFAULT 'received'
        CHECK (
            vendor_order_status IN (
                'received',
                'accepted',
                'preparing',
                'ready',
                'completed',
                'cancelled'
            )
        ),

    linked_by TEXT,

    linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    vendor_notes TEXT,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (order_id)
        REFERENCES orders(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (linked_by)
        REFERENCES vendor_users(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_vendor_order_links_vendor
ON vendor_order_links(vendor_id);

CREATE INDEX IF NOT EXISTS idx_vendor_order_links_status
ON vendor_order_links(vendor_order_status);

CREATE INDEX IF NOT EXISTS idx_vendor_order_links_order
ON vendor_order_links(order_id);


-- ------------------------------------------------------------
-- 5. VENDOR AUDIT LOG
-- Records important platform and vendor activity.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS vendor_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    vendor_id TEXT,

    actor_user_id TEXT,

    action TEXT NOT NULL,

    entity_type TEXT NOT NULL,

    entity_id TEXT,

    details_json TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE SET NULL,

    FOREIGN KEY (actor_user_id)
        REFERENCES vendor_users(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_vendor_audit_vendor
ON vendor_audit_log(vendor_id);

CREATE INDEX IF NOT EXISTS idx_vendor_audit_actor
ON vendor_audit_log(actor_user_id);

CREATE INDEX IF NOT EXISTS idx_vendor_audit_created
ON vendor_audit_log(created_at);


-- ============================================================
-- END MIGRATION 001
-- ============================================================

