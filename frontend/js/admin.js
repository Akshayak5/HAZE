let categories = [];

function goBack() {
  location.href = "/index.html";
}
document.getElementById("back-btn-dashboard").addEventListener("click", goBack);

function showDashboard() {
  document.getElementById("access-check").style.display = "none";
  document.getElementById("access-denied").style.display = "none";
  document.getElementById("admin-shell").style.display = "grid";
  loadCategories().then(() => {
    loadProducts();
    renderCategoriesTable();
  });
  loadOrders();
  loadPayments();
  loadInventory();
  loadCustomers();
  loadReports();
}

function showAccessDenied() {
  document.getElementById("access-check").style.display = "none";
  document.getElementById("admin-shell").style.display = "none";
  document.getElementById("access-denied").style.display = "block";
}

// Admin access now rides on the normal user session (see login.html):
// logging in with an account that has IsAdmin = 1 in the database is what
// unlocks this dashboard — there's no separate admin key to enter here.
async function checkAdminAccess() {
  try {
    const { user } = await Api.getMe();
    if (user && user.isAdmin) {
      showDashboard();
    } else {
      showAccessDenied();
    }
  } catch (err) {
    showAccessDenied();
  }
}

document.getElementById("logout-btn").addEventListener("click", async () => {
  try {
    await Api.logout();
  } catch (err) {
    /* ignore */
  }
  location.href = "/login.html";
});

// ---------- Tabs ----------
const TAB_NAMES = ["reports", "products", "categories", "orders", "payments", "inventory", "customers"];
document.querySelectorAll(".admin-nav button[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".admin-nav button[data-tab]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    TAB_NAMES.forEach((name) => {
      document.getElementById(`tab-${name}`).style.display = name === btn.dataset.tab ? "block" : "none";
    });
  });
});

// ======================================================================
// PRODUCTS
// ======================================================================
async function loadCategories() {
  categories = await Api.getCategories();
  const select = document.getElementById("f-category");
  select.innerHTML = categories.map((c) => `<option value="${c.CategoryID}">${c.Name}</option>`).join("");
}

async function loadProducts() {
  const tbody = document.querySelector("#products-table tbody");
  tbody.innerHTML = `<tr><td colspan="6">Loading…</td></tr>`;
  try {
    const products = await Api.getProducts();
    tbody.innerHTML = products
      .map(
        (p) => `
        <tr>
          <td>${p.Name}</td>
          <td>${p.Brand}</td>
          <td>${p.CategoryName}</td>
          <td>${formatPrice(p.Price)}</td>
          <td>${p.Stock}</td>
          <td>
            <button class="btn btn-outline" data-edit="${p.ProductID}">Edit</button>
            <button class="btn btn-outline" data-delete="${p.ProductID}" style="color:var(--rose);">Delete</button>
          </td>
        </tr>`
      )
      .join("");

    tbody.querySelectorAll("[data-edit]").forEach((btn) =>
      btn.addEventListener("click", () => openProductModal(products.find((p) => p.ProductID == btn.dataset.edit)))
    );
    tbody.querySelectorAll("[data-delete]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Remove this product?")) return;
        await Api.adminDeleteProduct(btn.dataset.delete);
        loadProducts();
        loadInventory();
      })
    );
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6">Could not load products: ${err.message}</td></tr>`;
  }
}

function openProductModal(product = null) {
  document.getElementById("modal-title").textContent = product ? "Edit product" : "Add product";
  document.getElementById("product-id").value = product ? product.ProductID : "";
  document.getElementById("f-name").value = product ? product.Name : "";
  document.getElementById("f-brand").value = product ? product.Brand : "";
  document.getElementById("f-description").value = product ? product.Description || "" : "";
  document.getElementById("f-price").value = product ? product.Price : "";
  document.getElementById("f-stock").value = product ? product.Stock : "";
  document.getElementById("f-reorder").value = product ? product.ReorderLevel ?? 10 : 10;
  document.getElementById("f-category").value = product ? product.CategoryID : categories[0]?.CategoryID;
  document.getElementById("f-shade").value = product ? product.ShadeHex || "" : "";
  document.getElementById("f-image").value = product ? product.ImageURL || "" : "";
  document.getElementById("f-image-file").value = "";
  document.getElementById("f-image-filename").textContent = "No file chosen";
  renderPhotoPreview(product ? product.ImageURL : "");
  document.getElementById("product-modal").style.display = "flex";
}

// ---------- Photo upload (from device) ----------
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function renderPhotoPreview(src) {
  const box = document.getElementById("photo-preview");
  box.innerHTML = "";
  if (!src) {
    box.innerHTML = "<span>No photo</span>";
    return;
  }
  const img = document.createElement("img");
  img.alt = "Product photo preview";
  img.onerror = () => { box.innerHTML = "<span>Can't load image</span>"; };
  img.src = src;
  box.appendChild(img);
}

// Typing/pasting a URL updates the preview too.
document.getElementById("f-image").addEventListener("input", (e) => {
  renderPhotoPreview(e.target.value.trim());
});

// Choosing a file shows an instant local preview; the actual upload happens on Save.
document.getElementById("f-image-file").addEventListener("change", (e) => {
  const file = e.target.files[0];
  const nameEl = document.getElementById("f-image-filename");
  if (!file) {
    nameEl.textContent = "No file chosen";
    renderPhotoPreview(document.getElementById("f-image").value.trim());
    return;
  }
  if (!IMAGE_TYPES.includes(file.type)) {
    showToast("Please choose a JPG, PNG or WebP image");
    e.target.value = "";
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    showToast("Image is too large — max 2 MB");
    e.target.value = "";
    return;
  }
  nameEl.textContent = file.name;
  renderPhotoPreview(URL.createObjectURL(file));
});

document.getElementById("add-product-btn").addEventListener("click", () => openProductModal());
document.getElementById("cancel-modal-btn").addEventListener("click", () => {
  document.getElementById("product-modal").style.display = "none";
});

document.getElementById("product-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("product-id").value;
  const saveBtn = document.getElementById("save-product-btn");
  saveBtn.disabled = true;
  let imageUrl = document.getElementById("f-image").value.trim() || null;
  try {
    // A file picked from the device wins over whatever is in the URL box.
    const file = document.getElementById("f-image-file").files[0];
    if (file) {
      const uploaded = await Api.adminUploadImage(file);
      imageUrl = uploaded.url;
      document.getElementById("f-image").value = imageUrl;
    }
  } catch (err) {
    showToast(err.message);
    saveBtn.disabled = false;
    return;
  }
  const payload = {
    name: document.getElementById("f-name").value,
    brand: document.getElementById("f-brand").value,
    description: document.getElementById("f-description").value,
    price: parseFloat(document.getElementById("f-price").value),
    stock: parseInt(document.getElementById("f-stock").value),
    reorderLevel: parseInt(document.getElementById("f-reorder").value || 10),
    categoryId: parseInt(document.getElementById("f-category").value),
    shadeHex: document.getElementById("f-shade").value || null,
    imageUrl,
  };
  try {
    if (id) {
      await Api.adminUpdateProduct(id, payload);
    } else {
      await Api.adminAddProduct(payload);
    }
    document.getElementById("product-modal").style.display = "none";
    loadProducts();
    loadInventory();
    showToast("Product saved");
  } catch (err) {
    showToast(err.message);
  } finally {
    saveBtn.disabled = false;
  }
});

// ======================================================================
// CATEGORIES
// ======================================================================
function renderCategoriesTable() {
  const tbody = document.querySelector("#categories-table tbody");
  tbody.innerHTML = categories
    .map(
      (c) => `
      <tr>
        <td>${c.Name}</td>
        <td>${c.Slug}</td>
        <td>${c.Description || ""}</td>
        <td>
          <button class="btn btn-outline" data-edit-cat="${c.CategoryID}">Edit</button>
          <button class="btn btn-outline" data-delete-cat="${c.CategoryID}" style="color:var(--rose);">Delete</button>
        </td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll("[data-edit-cat]").forEach((btn) =>
    btn.addEventListener("click", () => openCategoryModal(categories.find((c) => c.CategoryID == btn.dataset.editCat)))
  );
  tbody.querySelectorAll("[data-delete-cat]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this category?")) return;
      try {
        await Api.adminDeleteCategory(btn.dataset.deleteCat);
        await loadCategories();
        renderCategoriesTable();
        showToast("Category deleted");
      } catch (err) {
        showToast(err.message);
      }
    })
  );
}

function openCategoryModal(category = null) {
  document.getElementById("category-modal-title").textContent = category ? "Edit category" : "Add category";
  document.getElementById("category-id").value = category ? category.CategoryID : "";
  document.getElementById("c-name").value = category ? category.Name : "";
  document.getElementById("c-slug").value = category ? category.Slug : "";
  document.getElementById("c-description").value = category ? category.Description || "" : "";
  document.getElementById("category-modal").style.display = "flex";
}

document.getElementById("add-category-btn").addEventListener("click", () => openCategoryModal());
document.getElementById("cancel-category-modal-btn").addEventListener("click", () => {
  document.getElementById("category-modal").style.display = "none";
});

document.getElementById("category-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("category-id").value;
  const payload = {
    name: document.getElementById("c-name").value,
    slug: document.getElementById("c-slug").value,
    description: document.getElementById("c-description").value,
  };
  try {
    if (id) {
      await Api.adminUpdateCategory(id, payload);
    } else {
      await Api.adminAddCategory(payload);
    }
    document.getElementById("category-modal").style.display = "none";
    await loadCategories();
    renderCategoriesTable();
    showToast("Category saved");
  } catch (err) {
    showToast(err.message);
  }
});

// ======================================================================
// ORDERS
// ======================================================================
async function loadOrders() {
  const tbody = document.querySelector("#orders-table tbody");
  tbody.innerHTML = `<tr><td colspan="7">Loading…</td></tr>`;
  try {
    const orders = await Api.adminGetOrders();
    const statuses = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled"];
    tbody.innerHTML = orders
      .map(
        (o) => `
        <tr>
          <td>#${o.OrderID}</td>
          <td>${o.CustomerName}<br><span class="product-brand">${o.CustomerEmail}</span></td>
          <td>${formatPrice(o.TotalAmount)}</td>
          <td><span class="status-badge">${o.PaymentMethod || "–"} · ${o.PaymentStatus || "–"}</span></td>
          <td>
            <select data-status="${o.OrderID}">
              ${statuses.map((s) => `<option value="${s}" ${s === o.Status ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </td>
          <td>${new Date(o.OrderDate).toLocaleDateString()}</td>
          <td><span class="status-badge">${o.items.length} item(s)</span></td>
        </tr>`
      )
      .join("");

    tbody.querySelectorAll("[data-status]").forEach((sel) =>
      sel.addEventListener("change", async () => {
        try {
          await Api.adminUpdateOrderStatus(sel.dataset.status, sel.value);
          showToast("Order status updated");
        } catch (err) {
          showToast(err.message);
        }
      })
    );
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7">Could not load orders: ${err.message}</td></tr>`;
  }
}

// ======================================================================
// PAYMENTS
// ======================================================================
async function loadPayments() {
  const tbody = document.querySelector("#payments-table tbody");
  tbody.innerHTML = `<tr><td colspan="6">Loading…</td></tr>`;
  try {
    const payments = await Api.adminGetPayments();
    const statuses = ["Pending", "Paid", "Failed", "Refunded"];
    tbody.innerHTML = payments
      .map(
        (p) => `
        <tr>
          <td>#${p.PaymentID}</td>
          <td>#${p.OrderID}</td>
          <td>${p.CustomerName}</td>
          <td>${p.Method}</td>
          <td>${formatPrice(p.Amount)}</td>
          <td>
            <select data-payment-status="${p.PaymentID}">
              ${statuses.map((s) => `<option value="${s}" ${s === p.Status ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </td>
        </tr>`
      )
      .join("");

    tbody.querySelectorAll("[data-payment-status]").forEach((sel) =>
      sel.addEventListener("change", async () => {
        try {
          await Api.adminUpdatePayment(sel.dataset.paymentStatus, sel.value);
          showToast("Payment status updated");
        } catch (err) {
          showToast(err.message);
        }
      })
    );
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6">Could not load payments: ${err.message}</td></tr>`;
  }
}

// ======================================================================
// INVENTORY
// ======================================================================
async function loadInventory() {
  const tbody = document.querySelector("#inventory-table tbody");
  tbody.innerHTML = `<tr><td colspan="5">Loading…</td></tr>`;
  try {
    const items = await Api.adminGetInventory();
    tbody.innerHTML = items
      .map(
        (i) => `
        <tr>
          <td>${i.Name}${i.LowStock ? ' <span class="status-badge" style="color:var(--rose);">Low stock</span>' : ""}</td>
          <td>${i.Brand}</td>
          <td>${i.Stock}</td>
          <td>${i.ReorderLevel}</td>
          <td><button class="btn btn-outline" data-adjust="${i.ProductID}" data-name="${i.Name}">Adjust</button></td>
        </tr>`
      )
      .join("");

    tbody.querySelectorAll("[data-adjust]").forEach((btn) =>
      btn.addEventListener("click", () => {
        document.getElementById("adjust-product-id").value = btn.dataset.adjust;
        document.getElementById("adjust-product-name").textContent = btn.dataset.name;
        document.getElementById("adjust-amount").value = "";
        document.getElementById("adjust-reason").value = "";
        document.getElementById("adjust-modal").style.display = "flex";
      })
    );
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5">Could not load inventory: ${err.message}</td></tr>`;
  }
}

document.getElementById("cancel-adjust-modal-btn").addEventListener("click", () => {
  document.getElementById("adjust-modal").style.display = "none";
});

document.getElementById("adjust-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const productId = document.getElementById("adjust-product-id").value;
  const changeAmount = parseInt(document.getElementById("adjust-amount").value);
  const reason = document.getElementById("adjust-reason").value;
  try {
    await Api.adminAdjustInventory(productId, changeAmount, reason);
    document.getElementById("adjust-modal").style.display = "none";
    loadInventory();
    loadProducts();
    showToast("Stock adjusted");
  } catch (err) {
    showToast(err.message);
  }
});

// ======================================================================
// CUSTOMERS
// ======================================================================
async function loadCustomers() {
  const tbody = document.querySelector("#customers-table tbody");
  tbody.innerHTML = `<tr><td colspan="5">Loading…</td></tr>`;
  try {
    const customers = await Api.adminGetCustomers();
    tbody.innerHTML = customers
      .map(
        (c) => `
        <tr>
          <td>${c.Name}</td>
          <td>${c.Email}</td>
          <td>${c.Phone || "–"}</td>
          <td>${c.OrderCount}</td>
          <td>${formatPrice(c.TotalSpent)}</td>
        </tr>`
      )
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5">Could not load customers: ${err.message}</td></tr>`;
  }
}

// ======================================================================
// REPORTS
// ======================================================================
async function loadReports() {
  try {
    const summary = await Api.adminGetReportsSummary();
    document.getElementById("stat-revenue").textContent = formatPrice(summary.totalRevenue);
    document.getElementById("stat-orders").textContent = summary.totalOrders;
    document.getElementById("stat-customers").textContent = summary.totalCustomers;
    document.getElementById("stat-lowstock").textContent = summary.lowStockCount;
  } catch (err) {
    showToast("Could not load report summary");
  }

  try {
    const top = await Api.adminGetTopProducts();
    document.querySelector("#top-products-table tbody").innerHTML = top
      .map((p) => `<tr><td>${p.ProductName}</td><td>${p.UnitsSold}</td><td>${formatPrice(p.Revenue)}</td></tr>`)
      .join("") || `<tr><td colspan="3">No sales yet</td></tr>`;
  } catch (err) {
    /* ignore */
  }

  try {
    const byDay = await Api.adminGetSalesByDay();
    document.querySelector("#sales-by-day-table tbody").innerHTML = byDay
      .map(
        (d) =>
          `<tr><td>${new Date(d.OrderDay).toLocaleDateString()}</td><td>${d.Orders}</td><td>${formatPrice(d.Revenue)}</td></tr>`
      )
      .join("") || `<tr><td colspan="3">No sales in the last 30 days</td></tr>`;
  } catch (err) {
    /* ignore */
  }
}

checkAdminAccess();