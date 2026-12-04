
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

function error(message, status = 400) {
  return json({ success: false, error: message }, status);
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function makeNumber(prefix) {
  const stamp = new Date().toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);

  const random = crypto.randomUUID()
    .slice(0, 6)
    .toUpperCase();

  return `${prefix}-${stamp}-${random}`;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function isAuthorized(request, env) {
  const token = env.VENDOR_ADMIN_TOKEN;

  if (!token) return false;

  const supplied = request.headers.get("Authorization") || "";

  return supplied === `Bearer ${token}`;
}

async function audit(
  db,
  action,
  entityType,
  entityId,
  vendorId = null,
  details = {}
) {
  await db.prepare(`
    INSERT INTO vendor_audit_log
      (vendor_id, actor_user_id, action, entity_type, entity_id, details_json)
    VALUES (?, NULL, ?, ?, ?, ?)
  `).bind(
    vendorId,
    action,
    entityType,
    entityId,
    JSON.stringify(details)
  ).run();
}

async function handleRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS,
    });
  }

  if (!env.DB) {
    return error("D1 database binding DB is missing", 500);
  }

  const db = env.DB;

  // ----------------------------------------------------------
  // PUBLIC HEALTH CHECK
  // ----------------------------------------------------------

  if (method === "GET" && path === "/api/health") {
    try {
      const result = await db.prepare(
        "SELECT 1 AS connected"
      ).first();

      return json({
        success: true,
        service: "sweet-edge-vendor-api",
        database: result?.connected === 1
          ? "connected"
          : "unknown",
        environment: "sandbox",
        timestamp: new Date().toISOString(),
      });
    } catch {
      return error("Database connection failed", 500);
    }
  }

  // All other routes require the server-side admin token.
  if (!isAuthorized(request, env)) {
    return error("Unauthorized. Valid admin token required.", 401);
  }

  // ----------------------------------------------------------
  // VENDORS
  // ----------------------------------------------------------

  if (path === "/api/vendors" && method === "GET") {
    const { results } = await db.prepare(`
      SELECT *
      FROM vendors
      ORDER BY created_at DESC
    `).all();

    return json({
      success: true,
      vendors: results,
    });
  }

  if (path === "/api/vendors" && method === "POST") {
    const body = await readJson(request);

    if (!body?.business_name || !body?.slug) {
      return error("business_name and slug are required");
    }

    const id = makeId("vendor");

    try {
      await db.prepare(`
        INSERT INTO vendors (
          id, business_name, slug, primary_contact, email, phone,
          website, business_type, billing_address, billing_city,
          billing_state, billing_zip, account_status, notes
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        body.business_name.trim(),
        body.slug.trim().toLowerCase(),
        body.primary_contact || null,
        body.email || null,
        body.phone || null,
        body.website || null,
        body.business_type || "other",
        body.billing_address || null,
        body.billing_city || null,
        body.billing_state || null,
        body.billing_zip || null,
        body.account_status || "pending",
        body.notes || null
      ).run();

      await audit(
        db,
        "vendor_created",
        "vendor",
        id,
        id,
        { business_name: body.business_name }
      );

      const vendor = await db.prepare(
        "SELECT * FROM vendors WHERE id = ?"
      ).bind(id).first();

      return json({ success: true, vendor }, 201);
    } catch (err) {
      return error(err.message || "Could not create vendor", 400);
    }
  }

  const vendorMatch = path.match(/^\/api\/vendors\/([^/]+)$/);

  if (vendorMatch && method === "GET") {
    const vendor = await db.prepare(
      "SELECT * FROM vendors WHERE id = ?"
    ).bind(vendorMatch[1]).first();

    if (!vendor) return error("Vendor not found", 404);

    return json({ success: true, vendor });
  }

  if (vendorMatch && method === "PATCH") {
    const id = vendorMatch[1];
    const body = await readJson(request);

    if (!body || Object.keys(body).length === 0) {
      return error("No update fields supplied");
    }

    const allowed = [
      "business_name",
      "primary_contact",
      "email",
      "phone",
      "website",
      "business_type",
      "billing_address",
      "billing_city",
      "billing_state",
      "billing_zip",
      "account_status",
      "contract_start",
      "contract_end",
      "notes",
    ];

    const fields = Object.keys(body)
      .filter((key) => allowed.includes(key));

    if (!fields.length) {
      return error("No valid update fields supplied");
    }

    const assignments = fields
      .map((field) => `${field} = ?`)
      .join(", ");

    const values = fields.map((field) => body[field]);

    try {
      await db.prepare(`
        UPDATE vendors
        SET ${assignments}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).bind(...values, id).run();

      await audit(
        db,
        "vendor_updated",
        "vendor",
        id,
        id,
        { fields }
      );

      const vendor = await db.prepare(
        "SELECT * FROM vendors WHERE id = ?"
      ).bind(id).first();

      if (!vendor) return error("Vendor not found", 404);

      return json({ success: true, vendor });
    } catch (err) {
      return error(err.message || "Could not update vendor", 400);
    }
  }

  // ----------------------------------------------------------
  // WHOLESALE PRODUCTS
  // ----------------------------------------------------------

  if (path === "/api/products" && method === "GET") {
    const activeOnly = url.searchParams.get("active") !== "false";

    const query = activeOnly
      ? `
          SELECT *
          FROM wholesale_products
          WHERE is_active = 1
          ORDER BY product_name
        `
      : `
          SELECT *
          FROM wholesale_products
          ORDER BY product_name
        `;

    const { results } = await db.prepare(query).all();

    return json({ success: true, products: results });
  }

  if (path === "/api/products" && method === "POST") {
    const body = await readJson(request);

    if (
      !body?.product_name ||
      !Number.isInteger(body.unit_price_cents)
    ) {
      return error(
        "product_name and integer unit_price_cents are required"
      );
    }

    if (body.unit_price_cents < 0) {
      return error("unit_price_cents cannot be negative");
    }

    const minimum = Number(body.minimum_quantity ?? 1);

    if (!Number.isInteger(minimum) || minimum < 1) {
      return error("minimum_quantity must be a positive integer");
    }

    const id = makeId("product");

    try {
      await db.prepare(`
        INSERT INTO wholesale_products (
          id, product_name, description, sku,
          unit_price_cents, minimum_quantity, is_active
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        body.product_name.trim(),
        body.description || null,
        body.sku || null,
        body.unit_price_cents,
        minimum,
        body.is_active === false ? 0 : 1
      ).run();

      await audit(
        db,
        "product_created",
        "wholesale_product",
        id,
        null,
        { product_name: body.product_name }
      );

      const product = await db.prepare(
        "SELECT * FROM wholesale_products WHERE id = ?"
      ).bind(id).first();

      return json({ success: true, product }, 201);
    } catch (err) {
      return error(err.message || "Could not create product", 400);
    }
  }

  const productMatch = path.match(/^\/api\/products\/([^/]+)$/);

  if (productMatch && method === "PATCH") {
    const id = productMatch[1];
    const body = await readJson(request);

    const allowed = [
      "product_name",
      "description",
      "sku",
      "unit_price_cents",
      "minimum_quantity",
      "is_active",
    ];

    const fields = Object.keys(body || {})
      .filter((key) => allowed.includes(key));

    if (!fields.length) {
      return error("No valid update fields supplied");
    }

    if (
      body.unit_price_cents !== undefined &&
      (!Number.isInteger(body.unit_price_cents) ||
        body.unit_price_cents < 0)
    ) {
      return error(
        "unit_price_cents must be a nonnegative integer"
      );
    }

    if (
      body.minimum_quantity !== undefined &&
      (!Number.isInteger(body.minimum_quantity) ||
        body.minimum_quantity < 1)
    ) {
      return error(
        "minimum_quantity must be a positive integer"
      );
    }

    const values = fields.map((field) =>
      field === "is_active"
        ? (body[field] ? 1 : 0)
        : body[field]
    );

    const assignments = fields
      .map((field) => `${field} = ?`)
      .join(", ");

    try {
      await db.prepare(`
        UPDATE wholesale_products
        SET ${assignments}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).bind(...values, id).run();

      const product = await db.prepare(
        "SELECT * FROM wholesale_products WHERE id = ?"
      ).bind(id).first();

      if (!product) return error("Product not found", 404);

      await audit(
        db,
        "product_updated",
        "wholesale_product",
        id
      );

      return json({ success: true, product });
    } catch (err) {
      return error(err.message || "Could not update product", 400);
    }
  }

  // ----------------------------------------------------------
  // VENDOR BILLING PROFILES
  // ----------------------------------------------------------

  const billingMatch = path.match(/^\/api\/billing\/([^/]+)$/);

  if (billingMatch && method === "GET") {
    const profile = await db.prepare(`
      SELECT *
      FROM vendor_billing_profiles
      WHERE vendor_id = ?
    `).bind(billingMatch[1]).first();

    if (!profile) {
      return error("Billing profile not found", 404);
    }

    return json({ success: true, billing: profile });
  }

  if (
    billingMatch &&
    (method === "POST" || method === "PUT")
  ) {
    const vendorId = billingMatch[1];
    const body = await readJson(request);

    if (!["billcom", "square"].includes(body?.billing_method)) {
      return error("billing_method must be billcom or square");
    }

    if (
      typeof body.payment_terms !== "string" ||
      !body.payment_terms.trim()
    ) {
      return error("Custom payment_terms are required");
    }

    const vendor = await db.prepare(
      "SELECT id FROM vendors WHERE id = ?"
    ).bind(vendorId).first();

    if (!vendor) return error("Vendor not found", 404);

    const id = makeId("billing");

    try {
      await db.prepare(`
        INSERT INTO vendor_billing_profiles (
          id, vendor_id, billing_method, payment_terms,
          billing_contact_name, billing_contact_email,
          billcom_submission_instructions
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(vendor_id) DO UPDATE SET
          billing_method = excluded.billing_method,
          payment_terms = excluded.payment_terms,
          billing_contact_name = excluded.billing_contact_name,
          billing_contact_email = excluded.billing_contact_email,
          billcom_submission_instructions =
            excluded.billcom_submission_instructions,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        id,
        vendorId,
        body.billing_method,
        body.payment_terms.trim(),
        body.billing_contact_name || null,
        body.billing_contact_email || null,
        body.billcom_submission_instructions || null
      ).run();

      await audit(
        db,
        "billing_profile_updated",
        "vendor_billing_profile",
        vendorId,
        vendorId,
        {
          billing_method: body.billing_method,
          payment_terms: body.payment_terms,
        }
      );

      const profile = await db.prepare(`
        SELECT *
        FROM vendor_billing_profiles
        WHERE vendor_id = ?
      `).bind(vendorId).first();

      return json({ success: true, billing: profile });
    } catch (err) {
      return error(
        err.message || "Could not save billing profile",
        400
      );
    }
  }

  // ----------------------------------------------------------
  // WHOLESALE ORDERS - HISTORY
  // ----------------------------------------------------------

  if (path === "/api/orders" && method === "GET") {
    const vendorId = url.searchParams.get("vendor_id");

    const query = vendorId
      ? db.prepare(`
          SELECT *
          FROM wholesale_orders
          WHERE vendor_id = ?
          ORDER BY created_at DESC
        `).bind(vendorId)
      : db.prepare(`
          SELECT *
          FROM wholesale_orders
          ORDER BY created_at DESC
        `);

    const { results } = await query.all();

    return json({ success: true, orders: results });
  }

  // ----------------------------------------------------------
  // CREATE WHOLESALE ORDER
  // ----------------------------------------------------------

  if (path === "/api/orders" && method === "POST") {
    const body = await readJson(request);

    if (
      !body?.vendor_id ||
      !Array.isArray(body.items) ||
      !body.items.length
    ) {
      return error(
        "vendor_id and a non-empty items array are required"
      );
    }

    const vendor = await db.prepare(`
      SELECT id
      FROM vendors
      WHERE id = ? AND account_status = 'active'
    `).bind(body.vendor_id).first();

    if (!vendor) {
      return error("Active vendor not found", 404);
    }

    const billing = await db.prepare(`
      SELECT billing_method, payment_terms
      FROM vendor_billing_profiles
      WHERE vendor_id = ?
    `).bind(body.vendor_id).first();

    if (!billing) {
      return error(
        "Configure this vendor's billing profile before ordering"
      );
    }

    const normalizedItems = [];
    let subtotal = 0;

    for (const item of body.items) {
      const quantity = Number(item.quantity);

      if (
        !item.product_id ||
        !Number.isInteger(quantity) ||
        quantity < 1
      ) {
        return error(
          "Each item requires product_id and a positive integer quantity"
        );
      }

      const product = await db.prepare(`
        SELECT
          id,
          product_name,
          unit_price_cents,
          minimum_quantity
        FROM wholesale_products
        WHERE id = ? AND is_active = 1
      `).bind(item.product_id).first();

      if (!product) {
        return error(
          `Product not available: ${item.product_id}`,
          400
        );
      }

      if (quantity < product.minimum_quantity) {
        return error(
          `${product.product_name} requires a minimum quantity of ${product.minimum_quantity}`
        );
      }

      const lineTotal = product.unit_price_cents * quantity;

      if (!Number.isSafeInteger(lineTotal)) {
        return error("Order line total is too large");
      }

      subtotal += lineTotal;

      if (!Number.isSafeInteger(subtotal)) {
        return error("Order total is too large");
      }

      normalizedItems.push({
        product_id: product.id,
        product_name: product.product_name,
        unit_price_cents: product.unit_price_cents,
        quantity,
        line_total_cents: lineTotal,
      });
    }

    const orderId = makeId("order");
    const orderNumber = makeNumber("SEW");

    const statements = [
      db.prepare(`
        INSERT INTO wholesale_orders (
          id, order_number, vendor_id, order_status,
          billing_method, payment_terms,
          subtotal_cents, total_cents, vendor_notes
        )
        VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, ?)
      `).bind(
        orderId,
        orderNumber,
        body.vendor_id,
        billing.billing_method,
        billing.payment_terms,
        subtotal,
        subtotal,
        body.vendor_notes || null
      ),

      ...normalizedItems.map((item) =>
        db.prepare(`
          INSERT INTO wholesale_order_items (
            id, wholesale_order_id, product_id, product_name,
            unit_price_cents, quantity, line_total_cents
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          makeId("item"),
          orderId,
          item.product_id,
          item.product_name,
          item.unit_price_cents,
          item.quantity,
          item.line_total_cents
        )
      ),

      db.prepare(`
        INSERT INTO vendor_audit_log (
          vendor_id, actor_user_id, action, entity_type,
          entity_id, details_json
        )
        VALUES (?, NULL, 'wholesale_order_created',
          'wholesale_order', ?, ?)
      `).bind(
        body.vendor_id,
        orderId,
        JSON.stringify({
          order_number: orderNumber,
          total_cents: subtotal,
        })
      ),
    ];

    try {
      await db.batch(statements);

      const order = await db.prepare(`
        SELECT *
        FROM wholesale_orders
        WHERE id = ?
      `).bind(orderId).first();

      const { results: items } = await db.prepare(`
        SELECT *
        FROM wholesale_order_items
        WHERE wholesale_order_id = ?
      `).bind(orderId).all();

      return json({
        success: true,
        order,
        items,
        message:
          "Order recorded successfully. No payment has been collected.",
      }, 201);
    } catch (err) {
      return error(
        err.message || "Could not create wholesale order",
        400
      );
    }
  }

  // ----------------------------------------------------------
  // SINGLE ORDER DETAILS
  // ----------------------------------------------------------

  const orderMatch = path.match(/^\/api\/orders\/([^/]+)$/);

  if (orderMatch && method === "GET") {
    const order = await db.prepare(`
      SELECT *
      FROM wholesale_orders
      WHERE id = ?
    `).bind(orderMatch[1]).first();

    if (!order) return error("Order not found", 404);

    const { results: items } = await db.prepare(`
      SELECT *
      FROM wholesale_order_items
      WHERE wholesale_order_id = ?
    `).bind(orderMatch[1]).all();

    return json({
      success: true,
      order,
      items,
    });
  }

  // ----------------------------------------------------------
  // INVOICE HISTORY
  // ----------------------------------------------------------

  if (path === "/api/invoices" && method === "GET") {
    const vendorId = url.searchParams.get("vendor_id");

    const query = vendorId
      ? db.prepare(`
          SELECT *
          FROM vendor_invoices
          WHERE vendor_id = ?
          ORDER BY created_at DESC
        `).bind(vendorId)
      : db.prepare(`
          SELECT *
          FROM vendor_invoices
          ORDER BY created_at DESC
        `);

    const { results } = await query.all();

    return json({ success: true, invoices: results });
  }

  return error("Route not found", 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (err) {
      console.error("Sweet Edge Vendor API error:", err);

      return error("Internal server error", 500);
    }
  },
};
