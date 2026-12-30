const CORS_HEADERS_BASE = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

const SESSION_HOURS_DEFAULT = 24;
const ADMIN_SESSION_HOURS = 4;
const PBKDF2_ITERATIONS = 100000;

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = String(env.APP_ORIGIN || "").replace(/\/+$/, "");

  const headers = {
    ...CORS_HEADERS_BASE,
    "Vary": "Origin",
  };

  // Only allow the exact configured frontend origin.
  if (origin && allowed && origin === allowed) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

function fail(message, status = 400, headers = {}) {
  return json({ success: false, error: message }, status, headers);
}

function id(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function number(prefix) {
  const stamp = new Date().toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);

  return `${prefix}-${stamp}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
}

async function bodyJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);

  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  return out;
}

function randomToken() {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );

  return bytesToHex(digest);
}

async function requestIpHash(request) {
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For") ||
    "unknown";

  return sha256(ip);
}

async function passwordHash(password, saltHex = null) {
  const salt = saltHex
    ? hexToBytes(saltHex)
    : crypto.getRandomValues(new Uint8Array(16));

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    key,
    256
  );

  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(bits)}`;
}

async function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith("pbkdf2_sha256$")) {
    return false;
  }

  const parts = stored.split("$");

  if (parts.length !== 4) return false;

  const [, iterations, salt, expected] = parts;

  if (Number(iterations) !== PBKDF2_ITERATIONS) {
    return false;
  }

  const actual = await passwordHash(password, salt);

  return actual.split("$")[3] === expected;
}

function bearer(request) {
  const value = request.headers.get("Authorization") || "";

  return value.startsWith("Bearer ")
    ? value.slice(7).trim()
    : "";
}

function validEmail(value) {
  return typeof value === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function escapeEmailHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function formatEmailMoney(cents) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(cents || 0) / 100);
}

async function sendSweetEdgeEmail(env, { to, subject, html, text }) {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM || "Sweet Edge <onboarding@resend.dev>";

  if (!apiKey || !validEmail(to)) {
    return { sent: false, reason: "email_not_configured" };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html,
        text,
      }),
    });

    if (!response.ok) {
      console.error("Sweet Edge email provider returned:", response.status);
      return { sent: false, reason: "provider_error" };
    }

    return { sent: true };
  } catch (error) {
    console.error("Sweet Edge email delivery failed:", error.message);
    return { sent: false, reason: "delivery_error" };
  }
}

function orderEmailItems(items) {
  return items.map((item) => `
    <tr>
      <td style="padding:10px;border-bottom:1px solid #eee">
        ${escapeEmailHtml(item.product_name)}
      </td>
      <td style="padding:10px;border-bottom:1px solid #eee">
        ${Number(item.quantity)}
      </td>
      <td style="padding:10px;border-bottom:1px solid #eee">
        ${formatEmailMoney(item.line_total_cents)}
      </td>
    </tr>
  `).join("");
}

async function sendOrderNotifications(env, {
  vendor,
  billing,
  order,
  items,
}) {
  const adminEmail =
    env.ORDER_NOTIFICATION_EMAIL || "sweetedgellc@gmail.com";

  const vendorEmail =
    billing?.billing_contact_email || vendor?.email || "";

  const rows = orderEmailItems(items);

  const html = `
    <div style="font-family:Arial,sans-serif;color:#29251f;max-width:650px;margin:auto">
      <h2 style="color:#8a5b3d">Sweet Edge Wholesale Order</h2>
      <p>A new wholesale order has been submitted.</p>
      <p><strong>Order:</strong> ${escapeEmailHtml(order.order_number)}</p>
      <p><strong>Vendor:</strong> ${escapeEmailHtml(vendor.business_name)}</p>
      <p><strong>Status:</strong> Submitted</p>
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr>
            <th align="left" style="padding:10px">Product</th>
            <th align="left" style="padding:10px">Qty</th>
            <th align="left" style="padding:10px">Total</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <h3>Total: ${formatEmailMoney(order.total_cents)}</h3>
      <p><strong>Billing:</strong> ${escapeEmailHtml(order.billing_method)}</p>
      <p><strong>Terms:</strong> ${escapeEmailHtml(order.payment_terms)}</p>
      <p><strong>Vendor notes:</strong> ${escapeEmailHtml(order.vendor_notes || "None")}</p>
      <p style="color:#777;font-size:12px">Sweet Edge Vendor Platform</p>
    </div>
  `;

  const plainText = [
    "New Sweet Edge wholesale order",
    `Order: ${order.order_number}`,
    `Vendor: ${vendor.business_name}`,
    `Total: ${formatEmailMoney(order.total_cents)}`,
    `Status: Submitted`,
  ].join("\n");

  const messages = [];

  if (validEmail(adminEmail)) {
    messages.push(
      sendSweetEdgeEmail(env, {
        to: adminEmail,
        subject: `New wholesale order ${order.order_number}`,
        html,
        text: plainText,
      })
    );
  }

  if (validEmail(vendorEmail)) {
    messages.push(
      sendSweetEdgeEmail(env, {
        to: vendorEmail,
        subject: `Sweet Edge order confirmation — ${order.order_number}`,
        html,
        text: plainText,
      })
    );
  }

  const results = await Promise.allSettled(messages);

  return {
    attempted: messages.length,
    sent: results.filter(
      (result) =>
        result.status === "fulfilled" && result.value.sent
    ).length,
  };
}

async function sendOrderStatusEmail(env, {
  vendor,
  order,
  oldStatus,
  newStatus,
}) {
  const recipient =
    vendor.billing_contact_email || vendor.email || "";

  if (!validEmail(recipient)) {
    return { sent: false, reason: "vendor_email_missing" };
  }

  const statusMessages = {
    accepted: "Your order has been accepted by Sweet Edge.",
    preparing: "Your order is now being prepared.",
    ready: "Your order is ready.",
    completed: "Your order has been marked completed.",
    cancelled: "Your order has been cancelled. Please contact Sweet Edge if you have questions.",
  };

  const message =
    statusMessages[newStatus] ||
    `Your order status has been updated to ${newStatus}.`;

  const html = `
    <div style="font-family:Arial,sans-serif;color:#29251f;max-width:650px;margin:auto">
      <h2 style="color:#8a5b3d">Sweet Edge Order Update</h2>
      <p>Hello ${escapeEmailHtml(vendor.primary_contact || vendor.business_name)},</p>
      <p>${escapeEmailHtml(message)}</p>
      <p><strong>Order:</strong> ${escapeEmailHtml(order.order_number)}</p>
      <p><strong>Previous status:</strong> ${escapeEmailHtml(oldStatus)}</p>
      <p><strong>Current status:</strong> ${escapeEmailHtml(newStatus)}</p>
      <p><strong>Order total:</strong> ${formatEmailMoney(order.total_cents)}</p>
      <p style="color:#777;font-size:12px">Sweet Edge Vendor Platform</p>
    </div>
  `;

  const text = [
    "Sweet Edge Order Update",
    `Hello ${vendor.primary_contact || vendor.business_name},`,
    message,
    `Order: ${order.order_number}`,
    `Previous status: ${oldStatus}`,
    `Current status: ${newStatus}`,
    `Order total: ${formatEmailMoney(order.total_cents)}`,
  ].join("\n");

  return sendSweetEdgeEmail(env, {
    to: recipient,
    subject: `Sweet Edge order ${order.order_number} — ${newStatus}`,
    html,
    text,
  });
}

function validMoney(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function validQuantity(value) {
  return Number.isInteger(value) && value >= 1;
}

function sessionHours(account, env) {
  if (account.role === "platform_admin") {
    return ADMIN_SESSION_HOURS;
  }

  const parsed = Number(
    env.SESSION_TTL_HOURS || SESSION_HOURS_DEFAULT
  );

  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 72
    ? parsed
    : SESSION_HOURS_DEFAULT;
}

async function audit(
  db,
  action,
  entityType,
  entityId,
  vendorId,
  actorId,
  details = {}
) {
  await db.prepare(`
    INSERT INTO vendor_audit_log (
      vendor_id,
      actor_user_id,
      actor_platform_account_id,
      action,
      entity_type,
      entity_id,
      details_json
    )
    VALUES (?, NULL, ?, ?, ?, ?, ?)
  `).bind(
    vendorId || null,
    actorId || null,
    action,
    entityType,
    entityId,
    JSON.stringify(details)
  ).run();
}

async function createSession(db, account, request, env) {
  const token = randomToken();
  const tokenHash = await sha256(token);

  const expires = new Date(
    Date.now() + sessionHours(account, env) * 60 * 60 * 1000
  ).toISOString();

  const ipHash = await requestIpHash(request);
  const userAgent = request.headers.get("User-Agent") || null;

  await db.prepare(`
    INSERT INTO platform_sessions (
      id,
      account_id,
      token_hash,
      expires_at,
      ip_hash,
      user_agent
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(
    id("session"),
    account.id,
    tokenHash,
    expires,
    ipHash,
    userAgent
  ).run();

  return {
    token,
    expires_at: expires,
  };
}


async function currentAccount(request, db) {
  const token = bearer(request);

  if (!token) return null;

  const tokenHash = await sha256(token);

  const account = await db.prepare(`
    SELECT
      a.id,
      a.vendor_id,
      a.email,
      a.display_name,
      a.role,
      a.account_status,
      a.mfa_enabled_at,
      s.id AS session_id,
      s.expires_at,
      s.last_reauthenticated_at
    FROM platform_sessions s
    JOIN platform_accounts a
      ON a.id = s.account_id
    WHERE s.token_hash = ?
      AND s.expires_at > CURRENT_TIMESTAMP
      AND s.revoked_at IS NULL
      AND a.account_status = 'active'
    LIMIT 1
  `).bind(tokenHash).first();

  if (!account) return null;

  await db.prepare(`
    UPDATE platform_sessions
    SET last_seen_at = CURRENT_TIMESTAMP
    WHERE id = ?
      AND revoked_at IS NULL
  `).bind(account.session_id).run();

  return account;
}


function requireRole(account, roles) {
  return Boolean(account && roles.includes(account.role));
}


async function getProductPrice(db, vendorId, product, quantity) {
  // A vendor must have an explicitly configured price.
  // Never fall back to the global wholesale price.
  const base = await db.prepare(`
    SELECT unit_price_cents, minimum_quantity
    FROM vendor_product_prices
    WHERE vendor_id = ? AND product_id = ?
  `).bind(vendorId, product.id).first();

  if (!base) {
    throw new Error(
      `${product.product_name} is not available to this vendor.`
    );
  }

  const { results: tiers } = await db.prepare(`
    SELECT minimum_quantity, unit_price_cents
    FROM vendor_product_price_tiers
    WHERE vendor_id = ? AND product_id = ?
    ORDER BY minimum_quantity ASC
  `).bind(vendorId, product.id).all();

  const minimum = Math.max(
    Number(product.minimum_quantity || 1),
    Number(base.minimum_quantity || 1)
  );

  if (quantity < minimum) {
    throw new Error(
      `${product.product_name} minimum order quantity is ${minimum}.`
    );
  }

  const eligible = (tiers || []).filter(
    (tier) => quantity >= tier.minimum_quantity
  );

  if (eligible.length) {
    const tier = eligible[eligible.length - 1];

    return {
      unit_price_cents: tier.unit_price_cents,
      pricing_source: "volume_tier",
      minimum_quantity: minimum,
      tier_minimum_quantity: tier.minimum_quantity,
    };
  }

  return {
    unit_price_cents: base.unit_price_cents,
    pricing_source: "vendor_negotiated",
    minimum_quantity: minimum,
    tier_minimum_quantity: null,
  };
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const headers = corsHeaders(request, env);
  const db = env.DB;

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (!db) return fail("D1 database binding DB is missing.", 500, headers);

  if (method === "GET" && path === "/api/health") {
    try {
      await db.prepare("SELECT 1").first();
      return json({
        success: true,
        service: "Sweet Edge Vendor API",
        database: "connected",
        environment: "sandbox",
      }, 200, headers);
    } catch {
      return fail("Database connection failed.", 500, headers);
    }
  }

  // --------------------------------------------------------
  // AUTH: ADMIN BOOTSTRAP
  // One-time setup, protected by VENDOR_ADMIN_TOKEN.
  // --------------------------------------------------------

  if (method === "POST" && path === "/api/auth/bootstrap-admin") {
    if (!env.VENDOR_ADMIN_TOKEN ||
        request.headers.get("Authorization") !== `Bearer ${env.VENDOR_ADMIN_TOKEN}`) {
      return fail("Unauthorized.", 401, headers);
    }

    const existing = await db.prepare(`
      SELECT id FROM platform_accounts
      WHERE role = 'platform_admin'
      LIMIT 1
    `).first();

    if (existing) {
      return fail("A platform admin already exists.", 409, headers);
    }

    const body = await bodyJson(request);

    if (!validEmail(body?.email) ||
        typeof body.password !== "string" ||
        body.password.length < 12) {
      return fail("A valid email and password of at least 12 characters are required.", 400, headers);
    }

    const accountId = id("account");
    const hash = await passwordHash(body.password);

    await db.prepare(`
      INSERT INTO platform_accounts
        (id, vendor_id, email, password_hash, display_name, role, account_status)
      VALUES (?, NULL, ?, ?, ?, 'platform_admin', 'active')
    `).bind(
      accountId,
      body.email.trim().toLowerCase(),
      hash,
      body.display_name || "Sweet Edge Admin"
    ).run();

    await audit(db, "admin_bootstrapped", "platform_account", accountId, null, accountId);

    return json({
      success: true,
      message: "Platform administrator created. Remove or rotate the bootstrap token after setup.",
    }, 201, headers);
  }

  // --------------------------------------------------------
  // AUTH: VENDOR REGISTRATION
  // Creates pending vendor and pending vendor_admin account.
  // --------------------------------------------------------

  if (method === "POST" && path === "/api/auth/register") {
    const body = await bodyJson(request);

    if (!body?.business_name?.trim() ||
        !body?.primary_contact?.trim() ||
        !validEmail(body?.email) ||
        typeof body.password !== "string" ||
        body.password.length < 12) {
      return fail("Business name, contact name, valid email, and a password of at least 12 characters are required.", 400, headers);
    }

    const email = body.email.trim().toLowerCase();

    const existing = await db.prepare(`
      SELECT id FROM platform_accounts WHERE email = ?
    `).bind(email).first();

    if (existing) return fail("An account with this email already exists.", 409, headers);

    const slug = (body.slug || body.business_name)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    const vendorId = id("vendor");
    const accountId = id("account");
    const hash = await passwordHash(body.password);

    try {
      await db.batch([
        db.prepare(`
          INSERT INTO vendors (
            id, business_name, slug, primary_contact, email,
            phone, website, business_type, billing_address,
            billing_city, billing_state, billing_zip,
            account_status, notes
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
        `).bind(
          vendorId,
          body.business_name.trim(),
          `${slug}-${crypto.randomUUID().slice(0, 5)}`,
          body.primary_contact.trim(),
          email,
          body.phone || null,
          body.website || null,
          body.business_type || "other",
          body.billing_address || null,
          body.billing_city || null,
          body.billing_state || null,
          body.billing_zip || null,
          body.notes || null
        ),
        db.prepare(`
          INSERT INTO platform_accounts (
            id, vendor_id, email, password_hash, display_name,
            role, account_status
          )
          VALUES (?, ?, ?, ?, ?, 'vendor_admin', 'pending')
        `).bind(
          accountId,
          vendorId,
          email,
          hash,
          body.primary_contact.trim()
        ),
        db.prepare(`
          INSERT INTO vendor_audit_log (
            vendor_id, actor_user_id, action,
            entity_type, entity_id, details_json
          )
          VALUES (?, NULL, 'vendor_registration_submitted',
            'vendor', ?, '{}')
        `).bind(vendorId, vendorId),
      ]);

      return json({
        success: true,
        message: "Registration received. Your account will be available after Sweet Edge approval.",
        vendor_id: vendorId,
      }, 201, headers);
    } catch (err) {
      return fail(err.message || "Registration could not be completed.", 400, headers);
    }
  }

  // --------------------------------------------------------
  // AUTH: LOGIN
  // --------------------------------------------------------

  if (method === "POST" && path === "/api/auth/login") {
    const body = await bodyJson(request);
    const email = String(body?.email || "").trim().toLowerCase();

    if (!validEmail(email) || typeof body?.password !== "string") {
      return fail("Email and password are required.", 400, headers);
    }

    const ipHash = await requestIpHash(request);

    const account = await db.prepare(`
      SELECT *
      FROM platform_accounts
      WHERE email = ?
      LIMIT 1
    `).bind(email).first();

    if (
      account?.locked_until &&
      new Date(account.locked_until).getTime() > Date.now()
    ) {
      return fail("Too many unsuccessful attempts. Try again later.", 429, headers);
    }

    const recent = await db.prepare(`
      SELECT COUNT(*) AS attempts
      FROM platform_login_attempts
      WHERE attempted_at >= datetime('now', '-15 minutes')
        AND was_successful = 0
        AND (email = ? OR ip_hash = ?)
    `).bind(email, ipHash).first();

    if ((recent?.attempts || 0) >= 8) {
      return fail("Too many unsuccessful attempts. Try again later.", 429, headers);
    }

    const passwordValid = account
      ? await verifyPassword(body.password, account.password_hash)
      : false;

    const valid = Boolean(
      account &&
      account.account_status === "active" &&
      passwordValid
    );

    await db.prepare(`
      INSERT INTO platform_login_attempts
        (id, email, was_successful, ip_hash)
      VALUES (?, ?, ?, ?)
    `).bind(
      id("attempt"),
      email,
      valid ? 1 : 0,
      ipHash
    ).run();

    if (!valid) {
      if (account) {
        const failedCount = Number(account.failed_login_count || 0) + 1;
        const lockedUntil = failedCount >= 8
          ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
          : null;

        await db.prepare(`
          UPDATE platform_accounts
          SET failed_login_count = ?,
              locked_until = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).bind(failedCount, lockedUntil, account.id).run();
      }

      return fail(
        "Email or password is incorrect, or the account is not active.",
        401,
        headers
      );
    }

    await db.prepare(`
      UPDATE platform_accounts
      SET failed_login_count = 0,
          locked_until = NULL,
          last_login_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(account.id).run();

    const session = await createSession(db, account, request, env);

    return json({
      success: true,
      token: session.token,
      expires_at: session.expires_at,
      account: {
        id: account.id,
        vendor_id: account.vendor_id,
        email: account.email,
        display_name: account.display_name,
        role: account.role,
      },
    }, 200, headers);
  }

  // --------------------------------------------------------
  // AUTH: LOGOUT AND CURRENT USER
  // --------------------------------------------------------

  if (method === "POST" && path === "/api/auth/logout") {
    const token = bearer(request);
    if (token) {
      await db.prepare(`
        UPDATE platform_sessions
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE token_hash = ?
          AND revoked_at IS NULL
      `).bind(await sha256(token)).run();
    }
    return json({ success: true }, 200, headers);
  }

  const account = await currentAccount(request, db);

  if (method === "GET" && path === "/api/auth/me") {
    if (!account) return fail("Authentication required.", 401, headers);

    let vendor = null;
    if (account.vendor_id) {
      vendor = await db.prepare(`
        SELECT id, business_name, slug, account_status
        FROM vendors WHERE id = ?
      `).bind(account.vendor_id).first();
    }

    return json({
      success: true,
      account: {
        id: account.id,
        vendor_id: account.vendor_id,
        email: account.email,
        display_name: account.display_name,
        role: account.role,
      },
      vendor,
    }, 200, headers);
  }

  if (!account) return fail("Authentication required.", 401, headers);

  const isAdmin = account.role === "platform_admin";
  const isVendor = ["vendor_admin", "vendor_staff"].includes(account.role);


  // --------------------------------------------------------
  // ADMIN: SYNC VENDOR PLATFORM DATA TO GOOGLE SHEETS
  // Sandbox-only integration.
  // --------------------------------------------------------

  if (
    path === "/api/admin/sync-google-sheets" &&
    method === "POST"
  ) {
    if (!isAdmin) {
      return fail("Forbidden.", 403, headers);
    }

    if (!env.SHEETS_WEBHOOK_URL || !env.SHEETS_SHARED_SECRET) {
      return fail(
        "Google Sheets integration is not configured.",
        503,
        headers
      );
    }

    try {
      const [
        vendors,
        vendorUsers,
        products,
        orders,
        orderItems,
        vendorPricing,
        vendorPricingTiers,
        invoices,
      ] = await Promise.all([

        db.prepare(`
          SELECT
            v.id,
            v.business_name,
            v.primary_contact,
            v.email,
            v.phone,
            v.website,
            v.billing_address,
            v.billing_city,
            v.billing_state,
            v.billing_zip,
            b.payment_terms,
            v.account_status,
            v.contract_start,
            v.contract_end,
            v.notes,
            v.created_at,
            v.updated_at
          FROM vendors v
          LEFT JOIN vendor_billing_profiles b
            ON b.vendor_id = v.id
          ORDER BY v.created_at
        `).all(),

        db.prepare(`
          SELECT
            id,
            vendor_id,
            email,
            display_name,
            role,
            account_status,
            last_login_at,
            created_at,
            updated_at
          FROM platform_accounts
          WHERE vendor_id IS NOT NULL
          ORDER BY created_at
        `).all(),

        db.prepare(`
          SELECT
            id,
            product_name,
            description,
            sku,
            is_active,
            created_at,
            updated_at
          FROM wholesale_products
          ORDER BY product_name
        `).all(),

        db.prepare(`
          SELECT
            id,
            order_number,
            vendor_id,
            order_status,
            billing_method,
            payment_terms,
            subtotal_cents,
            total_cents,
            vendor_notes,
            created_at,
            updated_at
          FROM wholesale_orders
          ORDER BY created_at
        `).all(),

        db.prepare(`
          SELECT
            id,
            wholesale_order_id,
            product_id,
            product_name,
            unit_price_cents,
            quantity,
            line_total_cents,
            created_at
          FROM wholesale_order_items
          ORDER BY created_at
        `).all(),

        db.prepare(`
          SELECT
            vp.id,
            vp.vendor_id,
            vp.product_id,
            p.sku,
            p.product_name,
            vp.unit_price_cents,
            vp.minimum_quantity,
            vp.created_at,
            vp.updated_at
          FROM vendor_product_prices vp
          INNER JOIN wholesale_products p
            ON p.id = vp.product_id
          ORDER BY vp.vendor_id, p.product_name
        `).all(),

        db.prepare(`
          SELECT
            vt.id,
            vt.vendor_id,
            vt.product_id,
            p.sku,
            p.product_name,
            vt.minimum_quantity,
            vt.unit_price_cents,
            vt.created_at,
            vt.updated_at
          FROM vendor_product_price_tiers vt
          INNER JOIN wholesale_products p
            ON p.id = vt.product_id
          ORDER BY vt.vendor_id, p.product_name, vt.minimum_quantity
        `).all(),

        db.prepare(`
          SELECT
            i.id,
            i.invoice_number,
            i.vendor_id,
            i.wholesale_order_id,
            i.billing_method,
            o.payment_terms,
            i.invoice_status,
            i.amount_cents,
            i.issued_at,
            i.due_at,
            i.paid_at,
            i.external_reference,
            i.notes,
            i.created_at,
            i.updated_at
          FROM vendor_invoices i
          LEFT JOIN wholesale_orders o
            ON o.id = i.wholesale_order_id
          ORDER BY i.created_at
        `).all(),
      ]);

      const syncId = id("sheetsync");

      const payload = {
        secret: env.SHEETS_SHARED_SECRET,
        type: "vendor_sync",
        data: {
          syncId,
          vendors: vendors.results || [],
          vendorUsers: vendorUsers.results || [],
          products: products.results || [],
          orders: orders.results || [],
          orderItems: orderItems.results || [],
          vendorPricing: vendorPricing.results || [],
          vendorPricingTiers: vendorPricingTiers.results || [],
          invoices: invoices.results || [],
        },
      };

      const sheetsResponse = await fetch(
        env.SHEETS_WEBHOOK_URL,
        {
          method: "POST",
          redirect: "follow",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );

      const responseText = await sheetsResponse.text();

      let sheetsResult;

      try {
        sheetsResult = JSON.parse(responseText);
      } catch {
        throw new Error(
          "Google Sheets returned an unreadable response."
        );
      }

      if (!sheetsResponse.ok || !sheetsResult.ok) {
        console.error(
          "Google Sheets sync rejected:",
          sheetsResult.error || sheetsResponse.status
        );

        return fail(
          sheetsResult.error || "Google Sheets sync failed.",
          502,
          headers
        );
      }

      return json({
        success: true,
        message: "Vendor platform data synced to Google Sheets.",
        syncId: sheetsResult.syncId,
        counts: sheetsResult.counts,
      }, 200, headers);

    } catch (error) {
      console.error(
        "Google Sheets sync failed:",
        error?.message || error
      );

      return fail(
        "Could not complete Google Sheets synchronization.",
        502,
        headers
      );
    }
  }

  
  // --------------------------------------------------------
  // ADMIN: VENDOR MANAGEMENT
  // --------------------------------------------------------

  if (path === "/api/admin/vendors" && method === "GET") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const { results } = await db.prepare(`
      SELECT
        v.*,
        (SELECT COUNT(*) FROM platform_accounts a WHERE a.vendor_id = v.id) AS user_count
      FROM vendors v
      ORDER BY v.created_at DESC
    `).all();

    return json({ success: true, vendors: results }, 200, headers);
  }

  const adminVendorMatch = path.match(/^\/api\/admin\/vendors\/([^/]+)$/);

  if (adminVendorMatch && method === "PATCH") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const vendorId = adminVendorMatch[1];
    const body = await bodyJson(request);
    const allowed = [
      "business_name", "primary_contact", "email", "phone",
      "website", "business_type", "billing_address",
      "billing_city", "billing_state", "billing_zip",
      "account_status", "contract_start", "contract_end", "notes",
    ];

    const fields = Object.keys(body || {}).filter((key) => allowed.includes(key));
    if (!fields.length) return fail("No valid vendor fields supplied.", 400, headers);

    if (body.account_status && !["pending", "active", "suspended", "inactive"].includes(body.account_status)) {
      return fail("Invalid vendor account status.", 400, headers);
    }

    const sets = fields.map((field) => `${field} = ?`).join(", ");
    try {
      await db.prepare(`
        UPDATE vendors
        SET ${sets}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).bind(...fields.map((field) => body[field]), vendorId).run();

      if (body.account_status === "active") {
        await db.prepare(`
          UPDATE platform_accounts
          SET account_status = 'active', updated_at = CURRENT_TIMESTAMP
          WHERE vendor_id = ?
            AND account_status = 'pending'
        `).bind(vendorId).run();
      } else if (["suspended", "inactive"].includes(body.account_status)) {
        await db.prepare(`
          UPDATE platform_accounts
          SET account_status = 'disabled', updated_at = CURRENT_TIMESTAMP
          WHERE vendor_id = ?
        `).bind(vendorId).run();

        await db.prepare(`
          UPDATE platform_sessions
          SET revoked_at = CURRENT_TIMESTAMP
          WHERE account_id IN (
            SELECT id FROM platform_accounts WHERE vendor_id = ?
          )
            AND revoked_at IS NULL
        `).bind(vendorId).run();
      }

      await audit(db, "vendor_updated", "vendor", vendorId, vendorId, account.id, { fields });
      const vendor = await db.prepare("SELECT * FROM vendors WHERE id = ?").bind(vendorId).first();

      if (!vendor) return fail("Vendor not found.", 404, headers);
      return json({ success: true, vendor }, 200, headers);
    } catch (err) {
      return fail(err.message || "Could not update vendor.", 400, headers);
    }
  }

  // --------------------------------------------------------
  // ADMIN: VENDOR ACCOUNTS
  // --------------------------------------------------------

  if (path === "/api/admin/accounts" && method === "GET") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const { results } = await db.prepare(`
      SELECT id, vendor_id, email, display_name, role,
             account_status, last_login_at, created_at
      FROM platform_accounts
      ORDER BY created_at DESC
    `).all();

    return json({ success: true, accounts: results }, 200, headers);
  }

  // --------------------------------------------------------
  // ADMIN: PRODUCT CATALOG
  // --------------------------------------------------------

  if (path === "/api/products" && method === "GET") {
    if (!isAdmin && !isVendor) {
      return fail("Forbidden.", 403, headers);
    }

    // Admins retain access to the complete active catalog.
    if (isAdmin) {
      const { results } = await db.prepare(`
        SELECT *
        FROM wholesale_products
        WHERE is_active = 1
        ORDER BY product_name
      `).all();

      return json({
        success: true,
        products: results,
      }, 200, headers);
    }

    // Vendors only see products with an explicitly configured price.
    const { results } = await db.prepare(`
      SELECT p.*
      FROM wholesale_products p
      INNER JOIN vendor_product_prices vp
        ON vp.product_id = p.id
       AND vp.vendor_id = ?
      WHERE p.is_active = 1
      ORDER BY p.product_name
    `).bind(account.vendor_id).all();

    const products = [];

    for (const product of results) {
      const base = await db.prepare(`
        SELECT minimum_quantity
        FROM vendor_product_prices
        WHERE vendor_id = ?
          AND product_id = ?
      `).bind(account.vendor_id, product.id).first();

      const catalogQuantity = Math.max(
        Number(product.minimum_quantity || 1),
        Number(base?.minimum_quantity || 1)
      );

      const pricing = await getProductPrice(
        db,
        account.vendor_id,
        product,
        catalogQuantity
      );

      products.push({
        ...product,
        unit_price_cents: pricing.unit_price_cents,
        pricing_source: pricing.pricing_source,
        minimum_quantity: pricing.minimum_quantity,
      });
    }

        return json({
      success: true,
      products,
    }, 200, headers);
  }

  if (path === "/api/products" && method === "POST") {
    
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const body = await bodyJson(request);
    const minimum = Number(body?.minimum_quantity ?? 1);

    if (!body?.product_name?.trim() ||
        !validMoney(body.unit_price_cents) ||
        !validQuantity(minimum)) {
      return fail("Product name, valid price in cents, and minimum quantity are required.", 400, headers);
    }

    const productId = id("product");

    try {
      await db.prepare(`
        INSERT INTO wholesale_products (
          id, product_name, description, sku,
          unit_price_cents, minimum_quantity, is_active
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        productId,
        body.product_name.trim(),
        body.description || null,
        body.sku || null,
        body.unit_price_cents,
        minimum,
        body.is_active === false ? 0 : 1
      ).run();

      await audit(db, "product_created", "wholesale_product", productId, null, account.id);
      const product = await db.prepare("SELECT * FROM wholesale_products WHERE id = ?").bind(productId).first();
      return json({ success: true, product }, 201, headers);
    } catch (err) {
      return fail(err.message || "Could not create product.", 400, headers);
    }
  }

  const productMatch = path.match(/^\/api\/products\/([^/]+)$/);

  if (productMatch && method === "PATCH") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const productId = productMatch[1];
    const body = await bodyJson(request);
    const allowed = [
      "product_name", "description", "sku",
      "unit_price_cents", "minimum_quantity", "is_active",
    ];
    const fields = Object.keys(body || {}).filter((key) => allowed.includes(key));

    if (!fields.length) return fail("No valid product fields supplied.", 400, headers);
    if (body.unit_price_cents !== undefined && !validMoney(body.unit_price_cents)) {
      return fail("Price must be a nonnegative integer in cents.", 400, headers);
    }
    if (body.minimum_quantity !== undefined && !validQuantity(body.minimum_quantity)) {
      return fail("Minimum quantity must be a positive integer.", 400, headers);
    }

    const values = fields.map((field) =>
      field === "is_active" ? (body[field] ? 1 : 0) : body[field]
    );

    try {
      await db.prepare(`
        UPDATE wholesale_products
        SET ${fields.map((field) => `${field} = ?`).join(", ")},
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).bind(...values, productId).run();

      const product = await db.prepare("SELECT * FROM wholesale_products WHERE id = ?").bind(productId).first();
      if (!product) return fail("Product not found.", 404, headers);

      await audit(db, "product_updated", "wholesale_product", productId, null, account.id);
      return json({ success: true, product }, 200, headers);
    } catch (err) {
      return fail(err.message || "Could not update product.", 400, headers);
    }
  }

  // --------------------------------------------------------
  // ADMIN: VENDOR PRICING AND VOLUME TIERS
  // --------------------------------------------------------

  const pricingMatch = path.match(/^\/api\/admin\/vendors\/([^/]+)\/prices$/);

  if (pricingMatch && method === "GET") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const vendorId = pricingMatch[1];
    const { results } = await db.prepare(`
      SELECT p.id AS product_id, p.product_name, p.sku,
             p.unit_price_cents AS standard_price_cents,
             p.minimum_quantity AS standard_minimum_quantity,
             vp.unit_price_cents AS vendor_price_cents,
             vp.minimum_quantity AS vendor_minimum_quantity
      FROM wholesale_products p
      LEFT JOIN vendor_product_prices vp
        ON vp.product_id = p.id AND vp.vendor_id = ?
      ORDER BY p.product_name
    `).bind(vendorId).all();

    const { results: tiers } = await db.prepare(`
      SELECT * FROM vendor_product_price_tiers
      WHERE vendor_id = ?
      ORDER BY product_id, minimum_quantity
    `).bind(vendorId).all();

    return json({ success: true, products: results, tiers }, 200, headers);
  }

  const priceMatch = path.match(
    /^\/api\/admin\/vendors\/([^/]+)\/prices\/([^/]+)$/
  );

  if (priceMatch && method === "PUT") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const [vendorId, productId] = priceMatch.slice(1);
    const body = await bodyJson(request);

    if (!validMoney(body?.unit_price_cents) ||
        (body.minimum_quantity != null && !validQuantity(body.minimum_quantity))) {
      return fail("Valid unit_price_cents and optional minimum_quantity are required.", 400, headers);
    }

    const priceId = id("vprice");

    try {
      await db.prepare(`
        INSERT INTO vendor_product_prices (
          id, vendor_id, product_id, unit_price_cents, minimum_quantity
        )
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(vendor_id, product_id)
        DO UPDATE SET
          unit_price_cents = excluded.unit_price_cents,
          minimum_quantity = excluded.minimum_quantity,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        priceId, vendorId, productId,
        body.unit_price_cents, body.minimum_quantity ?? null
      ).run();

      await audit(db, "vendor_price_updated", "vendor_product_price", productId, vendorId, account.id);
      return json({ success: true }, 200, headers);
    } catch (err) {
      return fail(err.message || "Could not save vendor price.", 400, headers);
    }
  }

  if (priceMatch && method === "DELETE") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const [vendorId, productId] = priceMatch.slice(1);

    await db.prepare(`
      DELETE FROM vendor_product_prices
      WHERE vendor_id = ? AND product_id = ?
    `).bind(vendorId, productId).run();

    await audit(db, "vendor_price_removed", "vendor_product_price", productId, vendorId, account.id);
    return json({ success: true }, 200, headers);
  }

  const tierMatch = path.match(
    /^\/api\/admin\/vendors\/([^/]+)\/prices\/([^/]+)\/tiers$/
  );

  if (tierMatch && method === "PUT") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const [vendorId, productId] = tierMatch.slice(1);
    const body = await bodyJson(request);

    if (!Array.isArray(body?.tiers)) {
      return fail("tiers must be an array.", 400, headers);
    }

    const seen = new Set();
    for (const tier of body.tiers) {
      if (!validQuantity(tier.minimum_quantity) ||
          !validMoney(tier.unit_price_cents) ||
          seen.has(tier.minimum_quantity)) {
        return fail("Each tier needs a unique positive minimum quantity and nonnegative integer price in cents.", 400, headers);
      }
      seen.add(tier.minimum_quantity);
    }

    const statements = [
      db.prepare(`
        DELETE FROM vendor_product_price_tiers
        WHERE vendor_id = ? AND product_id = ?
      `).bind(vendorId, productId),
      ...body.tiers.map((tier) => db.prepare(`
        INSERT INTO vendor_product_price_tiers (
          id, vendor_id, product_id, minimum_quantity, unit_price_cents
        )
        VALUES (?, ?, ?, ?, ?)
      `).bind(
        id("tier"), vendorId, productId,
        tier.minimum_quantity, tier.unit_price_cents
      )),
    ];

    try {
      await db.batch(statements);
      await audit(db, "vendor_volume_tiers_updated", "vendor_product_price_tiers", productId, vendorId, account.id, {
        tier_count: body.tiers.length,
      });
      return json({ success: true, tiers: body.tiers }, 200, headers);
    } catch (err) {
      return fail(err.message || "Could not save volume tiers.", 400, headers);
    }
  }

  // --------------------------------------------------------
  // BILLING PROFILES
  // --------------------------------------------------------

  const billingMatch = path.match(/^\/api\/billing\/([^/]+)$/);

  if (billingMatch) {
    const vendorId = billingMatch[1];

    if (isVendor && account.vendor_id !== vendorId) {
      return fail("Forbidden.", 403, headers);
    }
    if (!isAdmin && !isVendor) return fail("Forbidden.", 403, headers);

    if (method === "GET") {
      const billing = await db.prepare(`
        SELECT * FROM vendor_billing_profiles WHERE vendor_id = ?
      `).bind(vendorId).first();

      return json({ success: true, billing }, 200, headers);
    }

    if (method === "PUT" || method === "POST") {
      if (!isAdmin) return fail("Only Sweet Edge administrators can change billing settings.", 403, headers);

      const body = await bodyJson(request);

      if (!["billcom", "square"].includes(body?.billing_method) ||
          typeof body.payment_terms !== "string" ||
          !body.payment_terms.trim()) {
        return fail("Choose billcom or square and provide custom payment terms.", 400, headers);
      }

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
          billcom_submission_instructions = excluded.billcom_submission_instructions,
          updated_at = CURRENT_TIMESTAMP
      `).bind(
        id("billing"), vendorId, body.billing_method,
        body.payment_terms.trim(),
        body.billing_contact_name || null,
        body.billing_contact_email || null,
        body.billcom_submission_instructions || null
      ).run();

      await audit(db, "billing_profile_updated", "vendor_billing_profile", vendorId, vendorId, account.id);
      const billing = await db.prepare(`
        SELECT * FROM vendor_billing_profiles WHERE vendor_id = ?
      `).bind(vendorId).first();

      return json({ success: true, billing }, 200, headers);
    }
  }

  // --------------------------------------------------------
  // VENDOR PORTAL: ORDERS
  // --------------------------------------------------------

  if (path === "/api/orders" && method === "GET") {
    if (!isAdmin && !isVendor) return fail("Forbidden.", 403, headers);

    const vendorId = isVendor
      ? account.vendor_id
      : url.searchParams.get("vendor_id");

    if (isAdmin && !vendorId) {
      const { results } = await db.prepare(`
        SELECT * FROM wholesale_orders ORDER BY created_at DESC
      `).all();
      return json({ success: true, orders: results }, 200, headers);
    }

    const { results } = await db.prepare(`
      SELECT * FROM wholesale_orders
      WHERE vendor_id = ?
      ORDER BY created_at DESC
    `).bind(vendorId).all();

    return json({ success: true, orders: results }, 200, headers);
  }

  
  if (path === "/api/orders" && method === "POST") {
    if (!isVendor || account.role !== "vendor_admin") {
      return fail("Only vendor administrators can submit orders.", 403, headers);
    }

    const body = await bodyJson(request);

    if (!Array.isArray(body?.items) || !body.items.length) {
      return fail("A non-empty items array is required.", 400, headers);
    }

    const vendorId = account.vendor_id;

    // Load vendor details needed for email notifications.
    const vendor = await db.prepare(`
      SELECT id, business_name, email, primary_contact
      FROM vendors
      WHERE id = ? AND account_status = 'active'
    `).bind(vendorId).first();

    if (!vendor) {
      return fail("Vendor account is not active.", 403, headers);
    }

    // Load billing details and the vendor's notification email.
    const billing = await db.prepare(`
      SELECT billing_method, payment_terms, billing_contact_email
      FROM vendor_billing_profiles
      WHERE vendor_id = ?
    `).bind(vendorId).first();

    if (!billing) {
      return fail("Billing profile has not been configured.", 400, headers);
    }

    const normalized = [];
    let subtotal = 0;

    for (const item of body.items) {
      const quantity = Number(item.quantity);

      if (!item.product_id || !validQuantity(quantity)) {
        return fail(
          "Each order item needs a product_id and positive integer quantity.",
          400,
          headers
        );
      }

      const product = await db.prepare(`
        SELECT id, product_name, unit_price_cents, minimum_quantity
        FROM wholesale_products
        WHERE id = ? AND is_active = 1
      `).bind(item.product_id).first();

      if (!product) {
        return fail("One of the selected products is unavailable.", 400, headers);
      }

      let price;

      try {
        price = await getProductPrice(
          db,
          vendorId,
          product,
          quantity
        );
      } catch (err) {
        return fail(err.message, 400, headers);
      }

      const lineTotal = price.unit_price_cents * quantity;

      if (!Number.isSafeInteger(lineTotal)) {
        return fail("Order line total is too large.", 400, headers);
      }

      subtotal += lineTotal;

      if (!Number.isSafeInteger(subtotal)) {
        return fail("Order total is too large.", 400, headers);
      }

      normalized.push({
        product_id: product.id,
        product_name: product.product_name,
        unit_price_cents: price.unit_price_cents,
        quantity,
        line_total_cents: lineTotal,
        pricing_source: price.pricing_source,
        tier_minimum_quantity: price.tier_minimum_quantity,
      });
    }

    const orderId = id("order");
    const orderNumber = number("SEW");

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
        vendorId,
        billing.billing_method,
        billing.payment_terms,
        subtotal,
        subtotal,
        body.vendor_notes || null
      ),

      ...normalized.map((item) => db.prepare(`
        INSERT INTO wholesale_order_items (
          id, wholesale_order_id, product_id, product_name,
          unit_price_cents, quantity, line_total_cents
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id("item"),
        orderId,
        item.product_id,
        item.product_name,
        item.unit_price_cents,
        item.quantity,
        item.line_total_cents
      )),

      db.prepare(`
        INSERT INTO vendor_audit_log (
          vendor_id, actor_user_id, actor_platform_account_id, action,
          entity_type, entity_id, details_json
        )
        VALUES (?, NULL, ?, 'wholesale_order_created',
          'wholesale_order', ?, ?)
      `).bind(
        vendorId,
        account.id,
        orderId,
        JSON.stringify({
          order_number: orderNumber,
          total_cents: subtotal,
          pricing: normalized.map((item) => ({
            product_id: item.product_id,
            pricing_source: item.pricing_source,
            tier_minimum_quantity: item.tier_minimum_quantity,
          })),
        })
      ),
    ];

    try {
      // Save the order and its items first.
      await db.batch(statements);

      const order = await db.prepare(`
        SELECT * FROM wholesale_orders
        WHERE id = ?
      `).bind(orderId).first();

      const { results: items } = await db.prepare(`
        SELECT * FROM wholesale_order_items
        WHERE wholesale_order_id = ?
      `).bind(orderId).all();

      // Notifications are best-effort.
      // An email failure must never invalidate a saved order.
      let notifications = {
        attempted: 0,
        sent: 0,
        error: null,
      };

      try {
        notifications = await sendOrderNotifications(env, {
          vendor,
          billing,
          order,
          items,
        });
      } catch (emailError) {
        console.error(
          "Sweet Edge order notification error:",
          emailError?.message || emailError
        );

        notifications.error = "notification_error";
      }

      return json({
        success: true,
        order,
        items,
        notifications,
        message: "Order submitted. No payment has been collected.",
      }, 201, headers);

    } catch (err) {
      return fail(
        err.message || "Could not submit order.",
        400,
        headers
      );
    }
  }


  const orderMatch = path.match(/^\/api\/orders\/([^/]+)$/);

  if (orderMatch && method === "GET") {
    const order = await db.prepare(`
      SELECT * FROM wholesale_orders WHERE id = ?
    `).bind(orderMatch[1]).first();

    if (!order) return fail("Order not found.", 404, headers);
    if (isVendor && order.vendor_id !== account.vendor_id) {
      return fail("Forbidden.", 403, headers);
    }
    if (!isAdmin && !isVendor) return fail("Forbidden.", 403, headers);

    const { results: items } = await db.prepare(`
      SELECT * FROM wholesale_order_items
      WHERE wholesale_order_id = ?
    `).bind(order.id).all();

    return json({ success: true, order, items }, 200, headers);
  }

  
  if (orderMatch && method === "PATCH") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const body = await bodyJson(request);
    const allowed = [
      "draft",
      "submitted",
      "accepted",
      "preparing",
      "ready",
      "completed",
      "cancelled",
    ];

    if (!allowed.includes(body?.order_status)) {
      return fail("Invalid order status.", 400, headers);
    }

    const order = await db.prepare(`
      SELECT * FROM wholesale_orders WHERE id = ?
    `).bind(orderMatch[1]).first();

    if (!order) return fail("Order not found.", 404, headers);

    const oldStatus = order.order_status;
    const newStatus = body.order_status;

    if (oldStatus === newStatus) {
      return json({
        success: true,
        changed: false,
        notification: "not_needed",
      }, 200, headers);
    }

    await db.prepare(`
      UPDATE wholesale_orders
      SET order_status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(newStatus, orderMatch[1]).run();

    await audit(
      db,
      "order_status_updated",
      "wholesale_order",
      orderMatch[1],
      order.vendor_id,
      account.id,
      {
        old_status: oldStatus,
        new_status: newStatus,
      }
    );

    let notification = {
      sent: false,
      reason: "not_applicable",
    };

    if (["accepted", "preparing", "ready", "completed", "cancelled"].includes(newStatus)) {
      try {
        const vendor = await db.prepare(`
          SELECT
            v.business_name,
            v.primary_contact,
            v.email,
            b.billing_contact_email
          FROM vendors v
          LEFT JOIN vendor_billing_profiles b
            ON b.vendor_id = v.id
          WHERE v.id = ?
        `).bind(order.vendor_id).first();

        if (vendor) {
          notification = await sendOrderStatusEmail(env, {
            vendor,
            order,
            oldStatus,
            newStatus,
          });
        } else {
          notification = {
            sent: false,
            reason: "vendor_not_found",
          };
        }
      } catch (error) {
        console.error("Order status notification failed:", error.message);
        notification = {
          sent: false,
          reason: "notification_error",
        };
      }
    }

    return json({
      success: true,
      changed: true,
      old_status: oldStatus,
      new_status: newStatus,
      notification,
    }, 200, headers);
  }

  // --------------------------------------------------------
  // INVOICE HISTORY
  // --------------------------------------------------------

  if (path === "/api/invoices" && method === "GET") {
    if (!isAdmin && !isVendor) return fail("Forbidden.", 403, headers);

    const vendorId = isVendor
      ? account.vendor_id
      : url.searchParams.get("vendor_id");

    if (isAdmin && !vendorId) {
      const { results } = await db.prepare(`
        SELECT * FROM vendor_invoices ORDER BY created_at DESC
      `).all();
      return json({ success: true, invoices: results }, 200, headers);
    }

    const { results } = await db.prepare(`
      SELECT * FROM vendor_invoices
      WHERE vendor_id = ?
      ORDER BY created_at DESC
    `).bind(vendorId).all();

    return json({ success: true, invoices: results }, 200, headers);
  }

  if (path === "/api/invoices" && method === "POST") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const body = await bodyJson(request);

    if (!body?.vendor_id ||
        !["billcom", "square"].includes(body.billing_method) ||
        !["draft", "submitted", "awaiting_payment", "paid", "overdue", "void"].includes(body.invoice_status) ||
        !validMoney(body.amount_cents)) {
      return fail("Vendor, valid billing method, invoice status, and amount in cents are required.", 400, headers);
    }

    const vendor = await db.prepare("SELECT id FROM vendors WHERE id = ?").bind(body.vendor_id).first();
    if (!vendor) return fail("Vendor not found.", 404, headers);

    if (body.wholesale_order_id) {
      const order = await db.prepare(`
        SELECT id FROM wholesale_orders
        WHERE id = ? AND vendor_id = ?
      `).bind(body.wholesale_order_id, body.vendor_id).first();

      if (!order) return fail("Order does not belong to this vendor.", 400, headers);
    }

    const invoiceId = id("invoice");
    const invoiceNumber = body.invoice_number || number("SEI");

    await db.prepare(`
      INSERT INTO vendor_invoices (
        id, invoice_number, vendor_id, wholesale_order_id,
        billing_method, invoice_status, amount_cents,
        issued_at, due_at, external_reference, notes
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      invoiceId,
      invoiceNumber,
      body.vendor_id,
      body.wholesale_order_id || null,
      body.billing_method,
      body.invoice_status,
      body.amount_cents,
      body.issued_at || new Date().toISOString(),
      body.due_at || null,
      body.external_reference || null,
      body.notes || null
    ).run();

    await audit(db, "invoice_created", "vendor_invoice", invoiceId, body.vendor_id, account.id);
    const invoice = await db.prepare("SELECT * FROM vendor_invoices WHERE id = ?").bind(invoiceId).first();

    return json({ success: true, invoice }, 201, headers);
  }

  const invoiceMatch = path.match(/^\/api\/invoices\/([^/]+)$/);

  if (invoiceMatch && method === "PATCH") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const body = await bodyJson(request);
    const allowedStatuses = ["draft", "submitted", "awaiting_payment", "paid", "overdue", "void"];

    if (!allowedStatuses.includes(body?.invoice_status)) {
      return fail("Invalid invoice status.", 400, headers);
    }

    const paidAt = body.invoice_status === "paid"
      ? new Date().toISOString()
      : null;

    await db.prepare(`
      UPDATE vendor_invoices
      SET invoice_status = ?,
          paid_at = CASE WHEN ? IS NOT NULL THEN ? ELSE paid_at END,
          external_reference = COALESCE(?, external_reference),
          notes = COALESCE(?, notes),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(
      body.invoice_status,
      paidAt,
      paidAt,
      body.external_reference ?? null,
      body.notes ?? null,
      invoiceMatch[1]
    ).run();

    await audit(db, "invoice_status_updated", "vendor_invoice", invoiceMatch[1], null, account.id, {
      invoice_status: body.invoice_status,
    });

    const invoice = await db.prepare("SELECT * FROM vendor_invoices WHERE id = ?").bind(invoiceMatch[1]).first();
    if (!invoice) return fail("Invoice not found.", 404, headers);

    return json({ success: true, invoice }, 200, headers);
  }

  // --------------------------------------------------------
  // ADMIN: AUDIT LOG
  // --------------------------------------------------------

  if (path === "/api/admin/audit" && method === "GET") {
    if (!isAdmin) return fail("Forbidden.", 403, headers);

    const { results } = await db.prepare(`
      SELECT * FROM vendor_audit_log
      ORDER BY created_at DESC
      LIMIT 250
    `).all();

    return json({ success: true, entries: results }, 200, headers);
  }

  return fail("Route not found.", 404, headers);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (err) {
      console.error("Sweet Edge Vendor API:", err);
      const headers = corsHeaders(request, env);
      return fail("Internal server error.", 500, headers);
    }
  },
};
