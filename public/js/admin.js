
(() => {
  if (!SweetEdgeAPI.requireRole(["platform_admin"])) return;

  const $ = (selector) => document.querySelector(selector);
  const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;
  const cents = (amount) => Math.round(Number(amount || 0) * 100);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);

  let vendors = [];
  let products = [];

  function message(text, type = "") {
    $("#adminMessage").textContent = text;
    $("#adminMessage").className = `form-message ${type}`;
  }

  async function api(path, options) {
    return SweetEdgeAPI.request(path, options);
  }

  function table(headers, rows) {
    if (!rows.length) return `<p class="muted">Nothing to display yet.</p>`;
    return `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }

  function showView(name) {
    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    document.querySelectorAll(".nav-link").forEach((el) => el.classList.toggle("active", el.dataset.view === name));
    $(`#view-${name}`).classList.add("active");
    $("#pageTitle").textContent = document.querySelector(`[data-view="${name}"]`).textContent;
    loadView(name).catch((err) => message(err.message, "error"));
  }

  async function loadVendors() {
    const data = await api("/api/admin/vendors");
    vendors = data.vendors || [];

    $("#vendorsTable").innerHTML = table(
      ["Business", "Contact", "Email", "Status", "Actions"],
      vendors.map((v) => `
        <tr>
          <td><strong>${esc(v.business_name)}</strong><small>${esc(v.slug)}</small></td>
          <td>${esc(v.primary_contact)}</td>
          <td>${esc(v.email)}</td>
          <td><span class="status ${esc(v.account_status)}">${esc(v.account_status)}</span></td>
          <td>
            <select data-vendor-status="${esc(v.id)}">
              ${["pending", "active", "suspended", "inactive"].map((s) =>
                `<option value="${s}" ${s === v.account_status ? "selected" : ""}>${s}</option>`
              ).join("")}
            </select>
            <button class="button tiny" data-save-vendor="${esc(v.id)}">Save</button>
          </td>
        </tr>
      `)
    );

    const options = `<option value="">Choose a vendor</option>` +
      vendors.map((v) => `<option value="${esc(v.id)}">${esc(v.business_name)}</option>`).join("");

    $("#pricingVendor").innerHTML = options;
    $("#invoiceVendor").innerHTML = options;
  }

  async function loadProducts() {
    const data = await api("/api/products?active=false");
    products = data.products || [];

    $("#productsTable").innerHTML = table(
      ["Product", "SKU", "Standard price", "Minimum", "Status"],
      products.map((p) => `
        <tr>
          <td><strong>${esc(p.product_name)}</strong><small>${esc(p.description)}</small></td>
          <td>${esc(p.sku || "—")}</td>
          <td>${money(p.unit_price_cents)}</td>
          <td>${p.minimum_quantity}</td>
          <td><span class="status">${p.is_active ? "Active" : "Inactive"}</span></td>
        </tr>
      `)
    );
  }

  async function loadOrders() {
    const data = await api("/api/orders");
    $("#ordersTable").innerHTML = table(
      ["Order", "Vendor", "Date", "Total", "Status", "Update"],
      (data.orders || []).map((o) => {
        const vendor = vendors.find((v) => v.id === o.vendor_id);
        const statuses = ["draft", "submitted", "accepted", "preparing", "ready", "completed", "cancelled"];
        return `
          <tr>
            <td><strong>${esc(o.order_number)}</strong><small>${esc(o.id)}</small></td>
            <td>${esc(vendor?.business_name || o.vendor_id)}</td>
            <td>${esc(o.created_at)}</td>
            <td>${money(o.total_cents)}</td>
            <td><span class="status">${esc(o.order_status)}</span></td>
            <td>
              <select data-order-status="${esc(o.id)}">
                ${statuses.map((s) => `<option ${s === o.order_status ? "selected" : ""}>${s}</option>`).join("")}
              </select>
              <button class="button tiny" data-save-order="${esc(o.id)}">Save</button>
            </td>
          </tr>
        `;
      })
    );
  }

  async function loadInvoices() {
    const data = await api("/api/invoices");
    const statuses = ["draft", "submitted", "awaiting_payment", "paid", "overdue", "void"];

    $("#invoicesTable").innerHTML = table(
      ["Invoice", "Vendor", "Amount", "Method", "Due", "Status", "Update"],
      (data.invoices || []).map((i) => `
        <tr>
          <td><strong>${esc(i.invoice_number)}</strong><small>${esc(i.id)}</small></td>
          <td>${esc(vendors.find((v) => v.id === i.vendor_id)?.business_name || i.vendor_id)}</td>
          <td>${money(i.amount_cents)}</td>
          <td>${esc(i.billing_method)}</td>
          <td>${esc(i.due_at || "—")}</td>
          <td>${esc(i.invoice_status)}</td>
          <td>
            <select data-invoice-status="${esc(i.id)}">
              ${statuses.map((s) => `<option ${s === i.invoice_status ? "selected" : ""}>${s}</option>`).join("")}
            </select>
            <button class="button tiny" data-save-invoice="${esc(i.id)}">Save</button>
          </td>
        </tr>
      `)
    );
  }

  async function loadAccounts() {
    const data = await api("/api/admin/accounts");
    $("#accountsTable").innerHTML = table(
      ["Name", "Email", "Role", "Status", "Last login"],
      (data.accounts || []).map((a) => `
        <tr>
          <td>${esc(a.display_name)}</td>
          <td>${esc(a.email)}</td>
          <td>${esc(a.role)}</td>
          <td>${esc(a.account_status)}</td>
          <td>${esc(a.last_login_at || "Never")}</td>
        </tr>
      `)
    );
  }

  async function loadAudit() {
    const data = await api("/api/admin/audit");
    $("#auditTable").innerHTML = table(
      ["Date", "Action", "Entity", "Entity ID", "Details"],
      (data.entries || []).map((a) => `
        <tr>
          <td>${esc(a.created_at)}</td>
          <td>${esc(a.action)}</td>
          <td>${esc(a.entity_type)}</td>
          <td>${esc(a.entity_id)}</td>
          <td><code>${esc(a.details_json || "")}</code></td>
        </tr>
      `)
    );
  }

  async function loadOverview() {
    const [v, p, o, i] = await Promise.all([
      api("/api/admin/vendors"),
      api("/api/products?active=false"),
      api("/api/orders"),
      api("/api/invoices"),
    ]);
    vendors = v.vendors || [];
    products = p.products || [];
    $("#statVendors").textContent = vendors.length;
    $("#statProducts").textContent = products.length;
    $("#statOrders").textContent = (o.orders || []).length;
    $("#statInvoices").textContent = (i.invoices || []).length;
  }

  async function loadPricing(vendorId) {
    if (!vendorId) {
      $("#pricingEditor").innerHTML = "";
      return;
    }

    const data = await api(`/api/admin/vendors/${encodeURIComponent(vendorId)}/prices`);
    const tierMap = {};

    for (const tier of data.tiers || []) {
      (tierMap[tier.product_id] ||= []).push({
        minimum_quantity: tier.minimum_quantity,
        unit_price_cents: tier.unit_price_cents,
      });
    }

    $("#pricingEditor").innerHTML = (data.products || []).map((p) => {
      const tiers = tierMap[p.product_id] || [];
      return `
        <article class="pricing-card" data-pricing-product="${esc(p.product_id)}">
          <div class="pricing-title">
            <div><strong>${esc(p.product_name)}</strong><small>Standard: ${money(p.standard_price_cents)}</small></div>
          </div>
          <div class="form-grid compact">
            <label>Negotiated unit price ($)
              <input type="number" min="0" step="0.01" data-base-price value="${p.vendor_price_cents == null ? "" : (p.vendor_price_cents / 100).toFixed(2)}" placeholder="Use standard price">
            </label>
            <label>Vendor minimum quantity
              <input type="number" min="1" step="1" data-base-min value="${p.vendor_minimum_quantity ?? ""}" placeholder="${p.standard_minimum_quantity}">
            </label>
            <label class="full">Volume tiers (JSON)
              <textarea rows="3" data-tiers>${esc(JSON.stringify(tiers, null, 2))}</textarea>
              <small>Example: [{"minimum_quantity":10,"unit_price_cents":1800},{"minimum_quantity":25,"unit_price_cents":1600}]</small>
            </label>
            <div class="full"><button class="button secondary" data-save-pricing="${esc(p.product_id)}">Save pricing and tiers</button></div>
          </div>
        </article>
      `;
    }).join("") || `<p class="muted">No products are available yet.</p>`;
  }

  async function loadView(name) {
    if (name === "overview") await loadOverview();
    if (name === "vendors") await loadVendors();
    if (name === "catalog") await loadProducts();
    if (name === "pricing") {
      await loadVendors();
      await loadPricing($("#pricingVendor").value);
    }
    if (name === "orders") {
      await loadVendors();
      await loadOrders();
    }
    if (name === "invoices") {
      await loadVendors();
      await loadInvoices();
    }
    if (name === "accounts") await loadAccounts();
    if (name === "audit") await loadAudit();
  }

  document.querySelectorAll(".nav-link").forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.view));
  });

  $("#logoutButton").addEventListener("click", () => SweetEdgeAPI.logout());
  $("#refreshVendors").addEventListener("click", () => loadVendors());

  $("#pricingVendor").addEventListener("change", (event) => {
    loadPricing(event.target.value).catch((err) => message(err.message, "error"));
  });

  $("#productForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    try {
      await api("/api/products", {
        method: "POST",
        body: JSON.stringify({
          product_name: form.get("product_name"),
          sku: form.get("sku"),
          description: form.get("description"),
          unit_price_cents: cents(form.get("price")),
          minimum_quantity: Number(form.get("minimum_quantity")),
        }),
      });
      event.currentTarget.reset();
      message("Product added.", "success");
      await loadProducts();
    } catch (err) {
      message(err.message, "error");
    }
  });

  $("#invoiceForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    try {
      await api("/api/invoices", {
        method: "POST",
        body: JSON.stringify({
          vendor_id: form.get("vendor_id"),
          wholesale_order_id: form.get("wholesale_order_id") || null,
          billing_method: form.get("billing_method"),
          invoice_status: form.get("invoice_status"),
          amount_cents: cents(form.get("amount")),
          due_at: form.get("due_at") || null,
          notes: form.get("notes"),
        }),
      });
      event.currentTarget.reset();
      message("Invoice record created. No payment was collected.", "success");
      await loadInvoices();
    } catch (err) {
      message(err.message, "error");
    }
  });

  document.addEventListener("click", async (event) => {
    const vendorButton = event.target.closest("[data-save-vendor]");
    const orderButton = event.target.closest("[data-save-order]");
    const invoiceButton = event.target.closest("[data-save-invoice]");
    const pricingButton = event.target.closest("[data-save-pricing]");

    try {
      if (vendorButton) {
        const vendorId = vendorButton.dataset.saveVendor;
        const status = document.querySelector(`[data-vendor-status="${vendorId}"]`).value;
        await api(`/api/admin/vendors/${vendorId}`, {
          method: "PATCH",
          body: JSON.stringify({ account_status: status }),
        });
        message("Vendor status updated.", "success");
        await loadVendors();
      }

      if (orderButton) {
        const orderId = orderButton.dataset.saveOrder;
        const status = document.querySelector(`[data-order-status="${orderId}"]`).value;
        await api(`/api/orders/${orderId}`, {
          method: "PATCH",
          body: JSON.stringify({ order_status: status }),
        });
        message("Order status updated.", "success");
        await loadOrders();
      }

      if (invoiceButton) {
        const invoiceId = invoiceButton.dataset.saveInvoice;
        const status = document.querySelector(`[data-invoice-status="${invoiceId}"]`).value;
        await api(`/api/invoices/${invoiceId}`, {
          method: "PATCH",
          body: JSON.stringify({ invoice_status: status }),
        });
        message("Invoice status updated.", "success");
        await loadInvoices();
      }

      if (pricingButton) {
        const productId = pricingButton.dataset.savePricing;
        const card = pricingButton.closest(".pricing-card");
        const vendorId = $("#pricingVendor").value;
        const baseValue = card.querySelector("[data-base-price]").value;
        const minValue = card.querySelector("[data-base-min]").value;
        const tiers = JSON.parse(card.querySelector("[data-tiers]").value || "[]");

        if (baseValue !== "") {
          await api(`/api/admin/vendors/${vendorId}/prices/${productId}`, {
            method: "PUT",
            body: JSON.stringify({
              unit_price_cents: cents(baseValue),
              minimum_quantity: minValue ? Number(minValue) : null,
            }),
          });
        } else {
          try {
            await api(`/api/admin/vendors/${vendorId}/prices/${productId}`, {
              method: "DELETE",
            });
          } catch (err) {
            if (!err.message.toLowerCase().includes("not found")) throw err;
          }
        }

        await api(`/api/admin/vendors/${vendorId}/prices/${productId}/tiers`, {
          method: "PUT",
          body: JSON.stringify({ tiers }),
        });

        message("Vendor pricing and volume tiers saved.", "success");
        await loadPricing(vendorId);
      }
    } catch (err) {
      message(err.message, "error");
    }
  });

  (async () => {
    try {
      const { account } = await SweetEdgeAPI.me();
      $("#adminIdentity").textContent = account.display_name || account.email;
      await loadOverview();
    } catch {
      SweetEdgeAPI.logout();
    }
  })();
})();
