
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: CORS_HEADERS,
  });

const error = (message, status = 400) =>
  json({ success: false, error: message }, status);

const makeId = (prefix) =>
  `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;

const slugify = (value) =>
  String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

async function audit(db, action, entityType, entityId, vendorId = null) {
  await db.prepare(`
    INSERT INTO vendor_audit_log
      (vendor_id, action, entity_type, entity_id, details_json)
    VALUES (?, ?, ?, ?, ?)
  `).bind(
    vendorId,
    action,
    entityType,
    entityId,
    JSON.stringify({ source: "vendor_api" })
  ).run();
}

async function requireAdmin(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ")
    ? auth.slice(7)
    : "";

  return Boolean(
    env.VENDOR_ADMIN_TOKEN &&
    token &&
    token === env.VENDOR_ADMIN_TOKEN
  );
}

async function handleRequest(request, env) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS,
    });
  }

  if (!env.DB) {
    return error("D1 database binding DB is missing.", 500);
  }

  const db = env.DB;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;

  // Public health check
  if (path === "/api/health" && method === "GET") {
    return json({
      success: true,
      service: "Sweet Edge Vendor API",
      environment: env.ENVIRONMENT || "sandbox",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  }

  // All other routes require platform admin authentication.
  if (!(await requireAdmin(request, env))) {
    return error("Unauthorized. Valid admin token required.", 401);
  }

  let body = {};
  if (["POST", "PUT", "PATCH"].includes(method)) {
    try {
      body = await request.json();
    } catch {
      return error("Request body must contain valid JSON.");
    }
  }

  // ----------------------------------------------------------
  // VENDORS
  // ----------------------------------------------------------

  if (path === "/api/vendors" && method === "GET") {
    const result = await db.prepare(`
      SELECT *
      FROM vendors
      ORDER BY created_at DESC
    `).all();

    return json({ success: true, vendors: result.results });
  }

  if (path === "/api/vendors" && method === "POST") {
    if (!body.business_name || !body.business_type) {
      return error("business_name and business_type are required.");
    }

    const id = makeId("ven");
    const slug = slugify(body.slug || body.business_name);

    if (!slug) return error("A valid vendor slug is required.");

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
        body.business_name,
        slug,
        body.primary_contact || null,
        body.email || null,
        body.phone || null,
        body.website || null,
        body.business_type,
        body.billing_address || null,
        body.billing_city || null,
        body.billing_state || null,
        body.billing_zip || null,
        body.account_status || "pending",
        body.notes || null
      ).run();

      await audit(db, "vendor_created", "vendor", id, id);

      const vendor = await db.prepare(
        "SELECT * FROM vendors WHERE id = ?"
      ).bind(id).first();

      return json({ success: true, vendor }, 201);
    } catch (err) {
      return error(err.message, 400);
    }
  }

  const vendorMatch = path.match(/^\/api\/vendors\/([^/]+)$/);

  if (vendorMatch && method === "GET") {
    const vendor = await db.prepare(
      "SELECT * FROM vendors WHERE id = ?"
    ).bind(vendorMatch[1]).first();

    if (!vendor) return error("Vendor not found.", 404);

    return json({ success: true, vendor });
  }

  if (vendorMatch && method === "PATCH") {
    const vendorId = vendorMatch[1];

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

    const updates = Object.entries(body)
      .filter(([key, value]) => allowed.includes(key) && value !== undefined);

    if (!updates.length) return error("No valid fields supplied.");

    const setClause = updates.map(([key]) => `${key} = ?`).join(", ");

    try {
      await db.prepare(`
        UPDATE vendors
        SET ${setClause}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).bind(...updates.map(([, value]) => value), vendorId).run();

      await audit(db, "vendor_updated", "vendor", vendorId, vendorId);

      const vendor = await db.prepare(
        "SELECT * FROM vendors WHERE id = ?"
      ).bind(vendorId).first();

      if (!vendor) return error("Vendor not found.", 404);

      return json({ success: true, vendor });
    } catch (err) {
      return error(err.message, 400);
    }
  }

  // ----------------------------------------------------------
  // WHOLESALE PRODUCTS
  // ----------------------------------------------------------

  if (path === "/api/products" && method === "GET") {
    const result = await db.prepare(`
      SELECT *
      FROM wholesale_products
      ORDER BY created_at DESC
    `).all();

    return json({ success: true, products: result.results });
  }

  if (path === "/api/products" && method === "POST") {
    if (!body.name) return error("Product name is required.");

    const id = makeId("prd");

    try {
      await db.prepare(`
        INSERT INTO wholesale_products (
          id, name, description, sku, unit_price,
          minimum_quantity, is_active
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        body.name,
        body.description || null,
        body.sku || null,
        Number(body.unit_price || 0),
        Number(body.minimum_quantity || 1),
        body.is_active === false ? 0 : 1
      ).run();

      await audit(db, "product_created", "product", id);

      const product = await db.prepare(
        "SELECT * FROM wholesale_products WHERE id = ?"
      ).bind(id).first();

      return json({ success: true, product }, 201);
    } catch (err) {
      return error(err.message, 400);
    }
  }

  const productMatch = path.match(/^\/api\/products\/([^/]+)$/);

  if (productMatch && method === "PATCH") {
    const allowed = [
      "name",
      "description",
      "sku",
      "unit_price",
      "minimum_quantity",
      "is_active",
    ];

    const updates = Object.entries(body)
      .filter(([key, value]) => allowed.includes(key) && value !== undefined);

    if (!updates.length) return error("No valid product fields supplied.");

    const setClause = updates.map(([key]) => `${key} = ?`).join(", ");

    try {
      await db.prepare(`
        UPDATE wholesale_products
        SET ${setClause}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).bind(...updates.map(([, value]) => value), productMatch[1]).run();

      await audit(db, "product_updated", "product", productMatch[1]);

      const product = await db.prepare(
        "SELECT * FROM wholesale_products WHERE id = ?"
      ).bind(productMatch[1]).first();

      if (!product) return error("Product not found.", 404);

      return json({ success: true, product });
    } catch (err) {
      return error(err.message, 400);
    }
  }

  // ----------------------------------------------------------
  // VENDOR BILLING PROFILES
  // ----------------------------------------------------------

  const billingMatch = path.match(/^\/api\/billing\/([^/]+)$/);

  if (billingMatch && ["GET", "POST", "PUT"].includes(method)) {
    const vendorId = billingMatch[1];

    const vendor = await db.prepare(
      "SELECT id FROM vendors WHERE id = ?"
    ).bind(vendorId).first();

    if (!vendor) return error("Vendor not found.", 404);

    if (method === "GET") {
      const profile = await db.prepare(`
        SELECT *
        FROM vendor_billing_profiles
        WHERE vendor_id = ?
      `).bind(vendorId).first();

      return json({ success: true, billing: profile });
    }

    const billingMethod = body.billing_method;

    if (!["square_upfront", "customer_bill_com"].includes(billingMethod)) {
      return error(
        "billing_method must be square_upfront or customer_bill_com."
      );
    }

    const existing = await db.prepare(`
      SELECT id FROM vendor_billing_profiles WHERE vendor_id = ?
    `).bind(vendorId).first();

    const id = existing?.id || makeId("bill");

    try {
      if (existing) {
        await db.prepare(`
          UPDATE vendor_billing_profiles
          SET billing_method = ?,
              payment_terms = ?,
              billing_contact_name = ?,
              billing_contact_email = ?,
              billing_instructions = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE vendor_id = ?
        `).bind(
          billingMethod,
          body.payment_terms || "CUSTOM",
          body.billing_contact_name || null,
          body.billing_contact_email || null,
          body.billing_instructions || null,
          vendorId
        ).run();
      } else {
        await db.prepare(`
          INSERT INTO vendor_billing_profiles (
            id, vendor_id, billing_method, payment_terms,
            billing_contact_name, billing_contact_email,
            billing_instructions
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          id,
          vendorId,
          billingMethod,
          body.payment_terms || "CUSTOM",
          body.billing_contact_name || null,
          body.billing_contact_email || null,
          body.billing_instructions || null
        ).run();
      }

      await audit(db, "billing_profile_updated", "billing_profile", id, vendorId);

      const profile = await db.prepare(`
        SELECT *
        FROM vendor_billing_profiles
        WHERE vendor_id = ?
      `).bind(vendorId).first();

      return json({ success: true, billing: profile });
    } catch (err) {
      return error(err.message, 400);
    }
  }

  // ----------------------------------------------------------
  // BULK WHOLESALE ORDERS
  // ----------------------------------------------------------

  if (path === "/api/orders" && method === "POST") {
    if (!body.vendor_id || !Array.isArray(body.items) || !body.items.length) {
      return error("vendor_id and a non-empty items array are required.");
    }

    const vendor = await db.prepare(
      "SELECT * FROM vendors WHERE id = ?"
    ).bind(body.vendor_id).first();

    if (!vendor) return error("Vendor not found.", 404);

    if (vendor.account_status !== "active") {
      return error("Vendor account must be active to place orders.", 403);
    }

    const billing = await db.prepare(`
      SELECT * FROM vendor_billing_profiles WHERE vendor_id = ?
    `).bind(body.vendor_id).first();

    if (!billing) {
      return error("Configure this vendor's billing profile before ordering.", 400);
    }

    const orderId = makeId("ord");
    const orderNumber = `SE-${Date.now()}`;

    let subtotal = 0;
    const validatedItems = [];

    for (const item of body.items) {
      const quantity = Number(item.quantity);

      if (!item.product_id || !Number.isInteger(quantity) || quantity < 1) {
        return error("Each item requires a product_id and positive whole-number quantity.");
      }

      const product = await db.prepare(`
        SELECT * FROM wholesale_products
        WHERE id = ? AND is_active = 1
      `).bind(item.product_id).first();

      if (!product) {
        return error(`Product ${item.product_id} was not found or is inactive.`, 404);
      }

      if (quantity < Number(product.minimum_quantity || 1)) {
        return error(
          `${product.name} requires a minimum quantity of ${product.minimum_quantity}.`
        );
      }

      const unitPrice = Number(product.unit_price);
      const lineTotal = unitPrice * quantity;

      subtotal += lineTotal;

      validatedItems.push({
        product,
        quantity,
        unitPrice,
        lineTotal,
      });
    }

    const total = Math.round(subtotal * 100) / 100;

    try {
      await db.batch([
        db.prepare(`
          INSERT INTO wholesale_orders (
            id, vendor_id, order_number, status,
            subtotal, total, billing_status
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          orderId,
          body.vendor_id,
          orderNumber,
          "received",
          total,
          total,
          billing.billing_method === "square_upfront"
            ? "payment_required"
            : "invoice_required"
        ),

        ...validatedItems.map((item) =>
          db.prepare(`
            INSERT INTO wholesale_order_items (
              id, order_id, product_id, product_name,
              quantity, unit_price, line_total
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).bind(
            makeId("item"),
            orderId,
            item.product.id,
            item.product.name,
            item.quantity,
            item.unitPrice,
            item.lineTotal
          )
        ),
      ]);

      await audit(db, "wholesale_order_created", "wholesale_order", orderId, body.vendor_id);

      const order = await db.prepare(`
        SELECT * FROM wholesale_orders WHERE id = ?
      `).bind(orderId).first();

      const items = await db.prepare(`
        SELECT * FROM wholesale_order_items WHERE order_id = ?
      `).bind(orderId).all();

      return json({
        success: true,
        order,
        items: items.results,
        billing_method: billing.billing_method,
        message: "Order recorded successfully. No payment has been collected.",
      }, 201);
    } catch (err) {
      return error(err.message, 400);
    }
  }

  // ----------------------------------------------------------
  // ORDER HISTORY
  // ----------------------------------------------------------

  if (path === "/api/orders" && method === "GET") {
    const vendorId = url.searchParams.get("vendor_id");

    const result = vendorId
      ? await db.prepare(`
          SELECT * FROM wholesale_orders
          WHERE vendor_id = ?
          ORDER BY created_at DESC
        `).bind(vendorId).all()
      : await db.prepare(`
          SELECT * FROM wholesale_orders
          ORDER BY created_at DESC
        `).all();

    return json({ success: true, orders: result.results });
  }

  const orderMatch = path.match(/^\/api\/orders\/([^/]+)$/);

  if (orderMatch && method === "GET") {
    const order = await db.prepare(`
      SELECT * FROM wholesale_orders WHERE id = ?
    `).bind(orderMatch[1]).first();

    if (!order) return error("Order not found.", 404);

    const items = await db.prepare(`
      SELECT * FROM wholesale_order_items WHERE order_id = ?
    `).bind(orderMatch[1]).all();

    return json({
      success: true,
      order,
      items: items.results,
    });
  }

  // ----------------------------------------------------------
  // INVOICES
  // ----------------------------------------------------------

  if (path === "/api/invoices" && method === "GET") {
    const vendorId = url.searchParams.get("vendor_id");

    const result = vendorId
      ? await db.prepare(`
          SELECT * FROM vendor_invoices
          WHERE vendor_id = ?
          ORDER BY created_at DESC
        `).bind(vendorId).all()
      : await db.prepare(`
          SELECT * FROM vendor_invoices
          ORDER BY created_at DESC
        `).all();

    return json({ success: true, invoices: result.results });
  }

  return error("Route not found.", 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch (err) {
      console.error("Sweet Edge Vendor API error:", err);

      return json({
        success: false,
        error: "Internal server error.",
      }, 500);
    }
  },
};
