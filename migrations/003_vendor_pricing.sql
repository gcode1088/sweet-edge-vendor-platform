
-- =========================================================
-- SWEET EDGE VENDOR PLATFORM
-- MIGRATION 003: VENDOR-SPECIFIC PRICING
-- =========================================================

-- A vendor can have a negotiated price for an individual product.
-- If no vendor-specific price exists, the API can use the
-- standard wholesale_products.unit_price_cents value.

CREATE TABLE IF NOT EXISTS vendor_product_prices (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL,
  product_id TEXT NOT NULL,

  unit_price_cents INTEGER NOT NULL
    CHECK (unit_price_cents >= 0),

  minimum_quantity INTEGER
    CHECK (minimum_quantity IS NULL OR minimum_quantity >= 1),

  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (vendor_id, product_id),

  FOREIGN KEY (vendor_id)
    REFERENCES vendors(id)
    ON DELETE CASCADE,

  FOREIGN KEY (product_id)
    REFERENCES wholesale_products(id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vendor_product_prices_vendor
  ON vendor_product_prices(vendor_id);

CREATE INDEX IF NOT EXISTS idx_vendor_product_prices_product
  ON vendor_product_prices(product_id);


-- Optional quantity-based pricing for a specific vendor/product.
-- Example:
-- 1-9 units: negotiated base price
-- 10+ units: lower tier price
-- 25+ units: even lower tier price

CREATE TABLE IF NOT EXISTS vendor_product_price_tiers (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL,
  product_id TEXT NOT NULL,

  minimum_quantity INTEGER NOT NULL
    CHECK (minimum_quantity >= 1),

  unit_price_cents INTEGER NOT NULL
    CHECK (unit_price_cents >= 0),

  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (vendor_id, product_id, minimum_quantity),

  FOREIGN KEY (vendor_id)
    REFERENCES vendors(id)
    ON DELETE CASCADE,

  FOREIGN KEY (product_id)
    REFERENCES wholesale_products(id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vendor_price_tiers_lookup
  ON vendor_product_price_tiers(
    vendor_id,
    product_id,
    minimum_quantity
  );
