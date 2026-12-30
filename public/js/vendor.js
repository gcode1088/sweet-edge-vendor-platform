
(() => {
  if (!SweetEdgeAPI.requireRole(["vendor_admin", "vendor_staff"])) return;

  const $ = (selector) => document.querySelector(selector);
  const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);

  let products = [];
  const cart = new Map();

  function message(text, type = "") {
    $("#vendorMessage").textContent = text;
    $("#vendorMessage").className = `form-message ${type}`;
  }

  async function api(path, options) {
    return SweetEdgeAPI.request(path, options);
  }

  function showView(name) {
    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    document.querySelectorAll(".nav-link").forEach((el) => {
      el.classList.toggle("active", el.dataset.view === name);
    });
    $(`#view-${name}`).classList.add("active");
    loadView(name).catch((err) => message(err.message, "error"));
  }

  function renderProducts() {
    $("#productGrid").innerHTML = products.map((p) => `
      <article class="product-card">
        <div class="product-image-placeholder">SWEET EDGE</div>
        <div class="product-card-body">
          <p class="eyebrow">${esc(p.sku || "WHOLESALE")}</p>
          <h3>${esc(p.product_name)}</h3>
          <p class="muted">${esc(p.description || "Premium wholesale product.")}</p>
          <div class="product-price">${money(p.unit_price_cents)} <small>/ unit</small></div>
          <p class="minimum-note">Minimum order: ${p.minimum_quantity}</p>
          <div class="add-row">
            <input aria-label="Quantity for ${esc(p.product_name)}" type="number" min="${p.minimum_quantity}" step="1" value="${p.minimum_quantity}" data-quantity="${esc(p.id)}">
            <button class="button secondary" data-add="${esc(p.id)}">Add</button>
          </div>
        </div>
      </article>
    `).join("") || `<p class="muted">The wholesale catalog is currently empty.</p>`;
  }

  function renderCart() {
    let total = 0;
    const rows = [];

    for (const [productId, item] of cart.entries()) {
      const line = item.unit_price_cents * item.quantity;
      total += line;
      rows.push(`
        <div class="cart-line">
          <div><strong>${esc(item.product_name)}</strong><small>${item.quantity} × ${money(item.unit_price_cents)}</small></div>
          <div class="cart-line-actions">
            <strong>${money(line)}</strong>
            <button class="text-button" data-remove="${esc(productId)}">Remove</button>
          </div>
        </div>
      `);
    }

    $("#cartItems").innerHTML = rows.join("") || `<p class="muted">Your cart is empty.</p>`;
    $("#cartTotal").textContent = money(total);
    $("#submitOrder").disabled = cart.size === 0;
  }

  async function loadCatalog() {
    const data = await api("/api/products");
    products = data.products || [];
    renderProducts();
  }

  async function loadOrders() {
    const data = await api("/api/orders");
    const orders = data.orders || [];

    $("#vendorOrders").innerHTML = orders.length
      ? `<table><thead><tr><th>Order</th><th>Submitted</th><th>Total</th><th>Status</th></tr></thead><tbody>
          ${orders.map((o) => `
            <tr>
              <td><strong>${esc(o.order_number)}</strong><small>${esc(o.id)}</small></td>
              <td>${esc(o.created_at)}</td>
              <td>${money(o.total_cents)}</td>
              <td><span class="status">${esc(o.order_status)}</span></td>
            </tr>
          `).join("")}
        </tbody></table>`
      : `<p class="muted">You haven't submitted any orders yet.</p>`;
  }

  async function loadBilling() {
    const { billing } = await api(`/api/billing/${encodeURIComponent(SweetEdgeAPI.account().vendor_id)}`);

    if (!billing) {
      $("#billingDetails").innerHTML = `<p class="muted">Your billing profile has not been configured. Please contact Sweet Edge.</p>`;
      return;
    }

    $("#billingDetails").innerHTML = `
      <div class="billing-summary">
        <p class="eyebrow">YOUR BILLING ARRANGEMENT</p>
        <h2>${billing.billing_method === "square" ? "Square upfront payment" : "Bill.com / accounts payable"}</h2>
        <div class="detail-row"><span>Payment terms</span><strong>${esc(billing.payment_terms)}</strong></div>
        <div class="detail-row"><span>Billing contact</span><strong>${esc(billing.billing_contact_name || "Not specified")}</strong></div>
        <div class="detail-row"><span>Billing email</span><strong>${esc(billing.billing_contact_email || "Not specified")}</strong></div>
        <div class="detail-row"><span>Instructions</span><p>${esc(billing.billcom_submission_instructions || "Contact Sweet Edge for invoice instructions.")}</p></div>
      </div>
      <p class="notice">This portal displays your billing arrangement. Square payment collection and Bill.com submission are not connected in this version.</p>
    `;
  }

  async function loadInvoices() {
    const data = await api("/api/invoices");
    const invoices = data.invoices || [];

    $("#vendorInvoices").innerHTML = invoices.length
      ? `<table><thead><tr><th>Invoice</th><th>Issued</th><th>Due</th><th>Amount</th><th>Status</th><th>Method</th></tr></thead><tbody>
          ${invoices.map((i) => `
            <tr>
              <td><strong>${esc(i.invoice_number)}</strong></td>
              <td>${esc(i.issued_at || "—")}</td>
              <td>${esc(i.due_at || "—")}</td>
              <td>${money(i.amount_cents)}</td>
              <td><span class="status">${esc(i.invoice_status)}</span></td>
              <td>${esc(i.billing_method)}</td>
            </tr>
          `).join("")}
        </tbody></table>`
      : `<p class="muted">No invoices have been recorded yet.</p>`;
  }

  async function loadView(name) {
    if (name === "shop") {
      await loadCatalog();
      renderCart();
    }
    if (name === "orders") await loadOrders();
    if (name === "billing") await loadBilling();
    if (name === "invoices") await loadInvoices();
  }

  document.querySelectorAll(".nav-link").forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.view));
  });

  $("#vendorLogout").addEventListener("click", () => SweetEdgeAPI.logout());

  document.addEventListener("click", (event) => {
    const addButton = event.target.closest("[data-add]");
    const removeButton = event.target.closest("[data-remove]");

    if (addButton) {
      const productId = addButton.dataset.add;
      const product = products.find((p) => p.id === productId);
      const quantityInput = document.querySelector(`[data-quantity="${productId}"]`);
      const quantity = Number(quantityInput.value);

      if (!product || !Number.isInteger(quantity) || quantity < product.minimum_quantity) {
        message(`Minimum quantity for this product is ${product?.minimum_quantity || 1}.`, "error");
        return;
      }

      const current = cart.get(productId);
      cart.set(productId, {
        product_id: productId,
        product_name: product.product_name,
        unit_price_cents: product.unit_price_cents,
        quantity: (current?.quantity || 0) + quantity,
      });

      message(`${product.product_name} added to your order.`, "success");
      renderCart();
    }

    if (removeButton) {
      cart.delete(removeButton.dataset.remove);
      renderCart();
    }
  });

   function showOrderSuccess(result) {
    const order = result.order;
    const items = result.items || [];

    const itemRows = items.map((item) => `
      <div class="detail-row" style="padding:12px 0;border-bottom:1px solid #e9e5dc;">
        <div>
          <strong>${esc(item.product_name)}</strong>
          <small style="display:block;color:#858078;">
            ${Number(item.quantity)} × ${money(item.unit_price_cents)}
          </small>
        </div>
        <strong>${money(item.line_total_cents)}</strong>
      </div>
    `).join("");

    $("#successOrderDetails").innerHTML = `
      <div class="billing-summary">
        <p class="eyebrow">ORDER CONFIRMATION</p>
        <div class="detail-row">
          <span>Order number</span>
          <strong>${esc(order.order_number)}</strong>
        </div>
        <div class="detail-row">
          <span>Submitted</span>
          <strong>${esc(order.created_at || "Just now")}</strong>
        </div>

        <div style="margin-top:22px;">
          <p class="eyebrow">ORDER ITEMS</p>
          ${itemRows}
        </div>

        <div class="detail-row" style="margin-top:18px;">
          <span>Order total</span>
          <strong style="font-size:22px;">${money(order.total_cents)}</strong>
        </div>

        <div class="detail-row">
          <span>Billing method</span>
          <strong>${order.billing_method === "billcom"
  ? "Bill.com"
  : order.billing_method === "square"
    ? "Square"
    : esc(order.billing_method || "Not specified")}</strong>
        </div>

        <div class="detail-row">
          <span>Payment terms</span>
          <strong>${esc(order.payment_terms)}</strong>
        </div>
      </div>

      <p class="notice" style="margin-top:20px;">
        Your order has been received by Sweet Edge.
        No payment has been collected at this stage.
        Billing will follow your account agreement.
      </p>
    `;

    showView("success");
  }

  $("#submitOrder").addEventListener("click", async () => {
    if (!cart.size) return;

    const button = $("#submitOrder");
    button.disabled = true;
    button.textContent = "Submitting…";

    try {
      const result = await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          items: [...cart.values()].map((item) => ({
            product_id: item.product_id,
            quantity: item.quantity,
          })),
          vendor_notes: $("#vendorNotes").value,
        }),
      });

      if (!result.success || !result.order?.order_number) {
        throw new Error("We couldn't confirm your order. Please check My Orders before trying again.");
      }

      // Only clear the cart after confirmed API success.
      cart.clear();
      $("#vendorNotes").value = "";
      renderCart();

      showOrderSuccess(result);

    } catch (err) {
      message(err.message, "error");
    } finally {
      button.textContent = "Submit wholesale order";
      button.disabled = cart.size === 0;
    }
  });

  $("#successOrdersButton").addEventListener("click", () => {
    showView("orders");
  });

  $("#successShopButton").addEventListener("click", () => {
    showView("shop");
  });

  (async () => {
    try {
      const { account, vendor } = await SweetEdgeAPI.me();

      if (!vendor || vendor.account_status !== "active") {
        await SweetEdgeAPI.logout();
        return;
      }

      $("#vendorHeading").textContent = vendor.business_name;
      $("#vendorIdentity").textContent = account.display_name || account.email;

      await loadCatalog();
      renderCart();
        } catch (err) {
      console.error("VENDOR SESSION CHECK FAILED:", err.message);
      message(`Session check failed: ${err.message}`, "error");
    }
  })();
})();
