let activeCategory = new URLSearchParams(location.search).get("category") || "";
let searchTerm = "";

function renderProducts(products) {
  const grid = document.getElementById("product-grid");
  if (!products.length) {
    grid.innerHTML = `<div class="empty-state"><h2>No products found</h2><p>Try a different search or category.</p></div>`;
    return;
  }
  grid.innerHTML = products
    .map(
      (p) => `
      <a class="product-card" href="/product.html?id=${p.ProductID}">
        <div class="product-thumb">
          ${
            p.ImageURL
              ? `<img src="${p.ImageURL}" alt="${p.Name}" loading="lazy" onerror="this.remove()">`
              : ""
          }
          <span class="product-thumb-fallback">${p.Name}</span>
          ${wishlistButtonHtml(p.ProductID)}
          ${p.ShadeHex ? `<span class="shade-dot" style="background:${p.ShadeHex}"></span>` : ""}
        </div>
        <div class="product-body">
          <span class="product-brand">${p.Brand}</span>
          <h3 class="product-name">${p.Name}</h3>
          ${ratingLineHtml(p.AvgRating, p.ReviewCount)}
          <span class="product-price">${formatPrice(p.Price)}</span>
        </div>
      </a>
    `
    )
    .join("");
  bindWishlistButtons(grid);
}

async function loadProducts() {
  const grid = document.getElementById("product-grid");
  grid.innerHTML = "<p>Loading products…</p>";
  try {
    const params = {};
    if (activeCategory) params.category = activeCategory;
    if (searchTerm) params.search = searchTerm;
    const products = await Api.getProducts(params);
    renderProducts(products);
  } catch (err) {
    grid.innerHTML = `<p>Could not load products: ${err.message}</p>`;
  }
}

async function loadCategories() {
  try {
    const categories = await Api.getCategories();
    const row = document.getElementById("category-chips");
    row.querySelectorAll(".chip[data-slug='']")[0]?.classList.toggle("active", !activeCategory);
    categories.forEach((c) => {
      const btn = document.createElement("button");
      btn.className = "chip" + (c.Slug === activeCategory ? " active" : "");
      btn.textContent = c.Name;
      btn.dataset.slug = c.Slug;
      row.appendChild(btn);
    });
    row.addEventListener("click", (e) => {
      if (e.target.tagName !== "BUTTON") return;
      row.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      e.target.classList.add("active");
      activeCategory = e.target.dataset.slug;
      loadProducts();
    });
  } catch (err) {
    console.error(err);
  }
}

document.getElementById("search-btn").addEventListener("click", () => {
  searchTerm = document.getElementById("search-input").value.trim();
  loadProducts();
});
document.getElementById("search-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    searchTerm = e.target.value.trim();
    loadProducts();
  }
});

loadCategories();
loadProducts();
updateCartBadge();