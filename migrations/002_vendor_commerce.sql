
-- ============================================================
-- SWEET EDGE VENDOR PLATFORM
-- MIGRATION 002: WHOLESALE COMMERCE AND BILLING
-- ============================================================

-- 1. Vendor-specific billing configuration
CREATE TABLE IF NOT EXISTS vendor_billing_profiles (
    id TEXT PRIMARY KEY,
    vendor_id TEXT NOT NULL UNIQUE,

    billing_method TEXT NOT NULL
        CHECK (billing_method IN ('billcom', 'square')),

    payment_terms TEXT NOT NULL DEFAULT 'Due on receipt',

    billing_contact_name TEXT,
    billing_contact_email TEXT,

    billcom_submission_instructions TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE RESTRICT
);

-- 2. Wholesale product catalog
CREATE TABLE IF NOT EXISTS wholesale_products (
    id TEXT PRIMARY KEY,

    product_name TEXT NOT NULL,
    description TEXT,

    sku TEXT UNIQUE,

    unit_price_cents INTEGER NOT NULL
        CHECK (unit_price_cents >= 0),

    minimum_quantity INTEGER NOT NULL DEFAULT 1
        CHECK (minimum_quantity >= 1),

    is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_wholesale_products_active
ON wholesale_products(is_active);

-- 3. Wholesale orders
CREATE TABLE IF NOT EXISTS wholesale_orders (
    id TEXT PRIMARY KEY,

    order_number TEXT NOT NULL UNIQUE,

    vendor_id TEXT NOT NULL,

    order_status TEXT NOT NULL DEFAULT 'draft'
        CHECK (
            order_status IN (
                'draft',
                'submitted',
                'accepted',
                'preparing',
                'ready',
                'completed',
                'cancelled'
            )
        ),

    billing_method TEXT NOT NULL
        CHECK (billing_method IN ('billcom', 'square')),

    payment_terms TEXT NOT NULL,

    subtotal_cents INTEGER NOT NULL DEFAULT 0,
    total_cents INTEGER NOT NULL DEFAULT 0,

    vendor_notes TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_wholesale_orders_vendor
ON wholesale_orders(vendor_id);

CREATE INDEX IF NOT EXISTS idx_wholesale_orders_status
ON wholesale_orders(order_status);

-- 4. Wholesale order line items
CREATE TABLE IF NOT EXISTS wholesale_order_items (
    id TEXT PRIMARY KEY,

    wholesale_order_id TEXT NOT NULL,

    product_id TEXT,

    product_name TEXT NOT NULL,

    unit_price_cents INTEGER NOT NULL
        CHECK (unit_price_cents >= 0),

    quantity INTEGER NOT NULL
        CHECK (quantity >= 1),

    line_total_cents INTEGER NOT NULL
        CHECK (line_total_cents >= 0),

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (wholesale_order_id)
        REFERENCES wholesale_orders(id)
        ON DELETE CASCADE,

    FOREIGN KEY (product_id)
        REFERENCES wholesale_products(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_wholesale_order_items_order
ON wholesale_order_items(wholesale_order_id);

-- 5. Vendor invoices
CREATE TABLE IF NOT EXISTS vendor_invoices (
    id TEXT PRIMARY KEY,

    invoice_number TEXT NOT NULL UNIQUE,

    vendor_id TEXT NOT NULL,

    wholesale_order_id TEXT,

    billing_method TEXT NOT NULL
        CHECK (billing_method IN ('billcom', 'square')),

    invoice_status TEXT NOT NULL DEFAULT 'draft'
        CHECK (
            invoice_status IN (
                'draft',
                'submitted',
                'awaiting_payment',
                'paid',
                'overdue',
                'void'
            )
        ),

    amount_cents INTEGER NOT NULL
        CHECK (amount_cents >= 0),

    issued_at TEXT,
    due_at TEXT,
    paid_at TEXT,

    external_reference TEXT,
    notes TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (vendor_id)
        REFERENCES vendors(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (wholesale_order_id)
        REFERENCES wholesale_orders(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_vendor_invoices_vendor
ON vendor_invoices(vendor_id);

CREATE INDEX IF NOT EXISTS idx_vendor_invoices_status
ON vendor_invoices(invoice_status);

-- ============================================================
-- END MIGRATION 002
-- ============================================================
