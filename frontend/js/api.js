/* Shared API + session helpers for the HAZE storefront */

const API_BASE = ""; // same-origin; Flask serves the frontend too

/* Guest session id. Only used for anonymous (not logged-in) carts — once
   somebody is logged in, the server ignores it and uses their account.
   It is wiped on every login / register / logout so one person's id is never
   reused by the next person on the same browser. */
function getSessionId() {
  let id = localStorage.getItem("haze_session_id");
  if (!id) {
    id = "sess_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("haze_session_id", id);
  }
  return id;
}

function resetSessionId() {
  localStorage.removeItem("haze_session_id");
  // old versions kept the wishlist in the browser — remove that shared copy
  localStorage.removeItem("haze_wishlist");
}

async function apiRequest(path, options = {}) {
  const res = await fetch(API_BASE + path, {
    ...options,
    credentials: "same-origin",
    cache: "no-store", // never reuse a cached API response (stale cart/wishlist)
    headers: {
      "Content-Type": "application/json",
      "X-Session-Id": getSessionId(),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

const Api = {
  register: async (payload) => {
    const data = await apiRequest("/api/auth/register", { method: "POST", body: JSON.stringify(payload) });
    resetSessionId();
    return data;
  },
  login: async (payload) => {
    const data = await apiRequest("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
    resetSessionId();
    return data;
  },
  logout: async () => {
    const data = await apiRequest("/api/auth/logout", { method: "POST" });
    resetSessionId();
    return data;
  },
  getMe: () => apiRequest("/api/auth/me"),
  forgotPassword: (email) =>
    apiRequest("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
  resetPassword: (token, password) =>
    apiRequest("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) }),

  getCategories: () => apiRequest("/api/categories"),
  getProducts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiRequest(`/api/products${qs ? "?" + qs : ""}`);
  },
  getProduct: (id) => apiRequest(`/api/products/${id}`),
  getReviews: (productId) => apiRequest(`/api/products/${productId}/reviews`),
  submitReview: (productId, payload) =>
    apiRequest(`/api/products/${productId}/reviews`, { method: "POST", body: JSON.stringify(payload) }),
  getCart: () => apiRequest(`/api/cart/${getSessionId()}`),
  addToCart: (productId, quantity = 1) =>
    apiRequest("/api/cart", {
      method: "POST",
      body: JSON.stringify({ sessionId: getSessionId(), productId, quantity }),
    }),
  updateCartItem: (cartId, quantity) =>
    apiRequest(`/api/cart/${cartId}`, {
      method: "PUT",
      body: JSON.stringify({ quantity }),
    }),
  removeCartItem: (cartId) => apiRequest(`/api/cart/${cartId}`, { method: "DELETE" }),
  checkout: (payload) =>
    apiRequest("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ sessionId: getSessionId(), ...payload }),
    }),
  getWishlist: () => apiRequest("/api/wishlist"),
  addToWishlist: (productId) => apiRequest(`/api/wishlist/${productId}`, { method: "POST" }),
  removeFromWishlist: (productId) => apiRequest(`/api/wishlist/${productId}`, { method: "DELETE" }),
  getMyOrders: () => apiRequest(`/api/orders/${getSessionId()}`),

  // Admin — these all rely on the logged-in session (see auth.js /
  // login.html) having Users.IsAdmin = 1; no separate admin key needed.
  adminGetOrders: () => apiRequest("/api/admin/orders"),
  adminUpdateOrderStatus: (orderId, status) =>
    apiRequest(`/api/admin/orders/${orderId}`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),
  adminAddProduct: (payload) =>
    apiRequest("/api/admin/products", { method: "POST", body: JSON.stringify(payload) }),
  adminUpdateProduct: (id, payload) =>
    apiRequest(`/api/admin/products/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  adminDeleteProduct: (id) => apiRequest(`/api/admin/products/${id}`, { method: "DELETE" }),
  // Upload a photo from the admin's device. Sent as multipart, so we can't use
  // apiRequest (it forces a JSON Content-Type); the browser sets the boundary.
  adminUploadImage: async (file) => {
    const form = new FormData();
    form.append("image", file);
    const res = await fetch(API_BASE + "/api/admin/upload-image", {
      method: "POST",
      credentials: "same-origin",
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
    return data; // { url: "/uploads/<file>" }
  },

  adminAddCategory: (payload) =>
    apiRequest("/api/admin/categories", { method: "POST", body: JSON.stringify(payload) }),
  adminUpdateCategory: (id, payload) =>
    apiRequest(`/api/admin/categories/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  adminDeleteCategory: (id) => apiRequest(`/api/admin/categories/${id}`, { method: "DELETE" }),

  adminGetPayments: () => apiRequest("/api/admin/payments"),
  adminUpdatePayment: (id, status) =>
    apiRequest(`/api/admin/payments/${id}`, { method: "PUT", body: JSON.stringify({ status }) }),

  adminGetInventory: () => apiRequest("/api/admin/inventory"),
  adminAdjustInventory: (productId, changeAmount, reason) =>
    apiRequest(`/api/admin/inventory/${productId}/adjust`, {
      method: "POST",
      body: JSON.stringify({ changeAmount, reason }),
    }),

  adminGetCustomers: () => apiRequest("/api/admin/customers"),
  adminGetCustomerDetail: (id) => apiRequest(`/api/admin/customers/${id}`),

  adminGetReportsSummary: () => apiRequest("/api/admin/reports/summary"),
  adminGetTopProducts: () => apiRequest("/api/admin/reports/top-products"),
  adminGetSalesByDay: () => apiRequest("/api/admin/reports/sales-by-day"),
};

function formatPrice(n) {
  return "₹" + Number(n).toFixed(2);
}

/* Reviews are user-written, so anything from them is escaped before it
   goes into innerHTML. */
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

/* Five stars, filled up to `rating` (fractions work: 4.3 fills 86%). */
function starsHtml(rating) {
  const r = Math.max(0, Math.min(5, Number(rating) || 0));
  const label = Number.isInteger(r) ? r : r.toFixed(1);
  return `<span class="stars" style="--rating:${r}" role="img" aria-label="${label} out of 5 stars"></span>`;
}

/* "★★★★☆ 4.3 (12)" line used on product cards and the detail page. */
function ratingLineHtml(avg, count) {
  if (!count) return `<div class="rating-line rating-none">No reviews yet</div>`;
  return `<div class="rating-line">${starsHtml(avg)}<span class="rating-num">${Number(avg).toFixed(1)}</span><span class="rating-count">(${count})</span></div>`;
}

function updateCartBadge() {
  Api.getCart()
    .then((data) => {
      const badge = document.getElementById("cart-count");
      if (badge) {
        const count = data.items.reduce((sum, i) => sum + i.Quantity, 0);
        badge.textContent = count;
      }
    })
    .catch(() => {});
}

function showToast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

/* When the user presses Back/Forward, the browser (especially Safari) may
   restore the page from its back/forward cache WITHOUT re-running any scripts,
   so the bag count shows whatever it was when they left. Re-sync on restore. */
window.addEventListener("pageshow", (event) => {
  const nav = performance.getEntriesByType("navigation")[0];
  const fromHistory = event.persisted || (nav && nav.type === "back_forward");
  if (fromHistory) updateCartBadge();
});