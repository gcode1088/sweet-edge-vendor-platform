
const SweetEdgeAPI = (() => {
  const API_BASE = "https://sweet-edge-vendor-api-sandbox.rdarby10.workers.dev";
  const TOKEN_KEY = "sweet_edge_vendor_session";
  const ACCOUNT_KEY = "sweet_edge_vendor_account";

  function token() {
    return sessionStorage.getItem(TOKEN_KEY);
  }

  function account() {
    try {
      return JSON.parse(sessionStorage.getItem(ACCOUNT_KEY) || "null");
    } catch {
      return null;
    }
  }

  function saveSession(data) {
    sessionStorage.setItem(TOKEN_KEY, data.token);
    sessionStorage.setItem(ACCOUNT_KEY, JSON.stringify(data.account));
  }

  function clearSession() {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ACCOUNT_KEY);
  }

  async function request(path, options = {}) {
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };

    if (token()) {
      headers.Authorization = `Bearer ${token()}`;
    }

    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });

    let data;

    try {
      data = await response.json();
    } catch {
      throw new Error("The server returned an invalid response.");
    }

    if (!response.ok || data.success === false) {
      //if (response.status === 401) clearSession();
      throw new Error(data.error || `Request failed (${response.status})`);
    }

    return data;
  }

  async function login(email, password) {
    const data = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    saveSession(data);
    return data;
  }

  async function register(payload) {
    return request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async function logout() {
    try {
      await request("/api/auth/logout", { method: "POST" });
    } finally {
      clearSession();
      location.href = "/index.html";
    }
  }

  async function me() {
    return request("/api/auth/me");
  }

  function requireRole(roles) {
    const current = account();

    if (!token() || !current || !roles.includes(current.role)) {
      location.href = "/index.html";
      return false;
    }

    return true;
  }

  return {
    request,
    login,
    register,
    logout,
    me,
    token,
    account,
    requireRole,
  };
})();
