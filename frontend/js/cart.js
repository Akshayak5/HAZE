async function loadCart() {
  const container = document.getElementById("cart-items");
  try {
    const { items, total } = await Api.getCart();
    if (!items.length) {
      container.innerHTML = `<div class="empty-state"><h2>Your bag is empty</h2><p>Find something you love.</p><br><a href="/index.html"><button class="btn btn-primary">Browse products</button></a></div>`;
      document.getElementById("checkout-btn").disabled = true;
    } else {
      container.innerHTML = items
        .map(
          (i) => `
        <div class="cart-item" data-cart-id="${i.CartID}">
          <div class="cart-thumb">${
            i.ImageURL ? `<img src="${i.ImageURL}" alt="${i.Name}" onerror="this.remove()">` : ""
          }</div>
          <div>
            <strong>${i.Name}</strong><br>
            <span class="product-brand">${i.Brand}</span>
          </div>
          <div class="qty-row" style="margin:0;">
            <button class="qty-dec" aria-label="Decrease">–</button>
            <span>${i.Quantity}</span>
            <button class="qty-inc" aria-label="Increase">+</button>
          </div>
          <div style="text-align:right;">
            <div class="product-price">${formatPrice(i.LineTotal)}</div>
            <button class="btn-remove" style="background:none;border:none;color:var(--rose);cursor:pointer;font-size:0.8rem;">Remove</button>
          </div>
        </div>
      `
        )
        .join("");
    }
    document.getElementById("cart-total").textContent = formatPrice(total);
    document.getElementById("cart-total-2").textContent = formatPrice(total);

    container.querySelectorAll(".qty-inc").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const row = e.target.closest(".cart-item");
        const cartId = row.dataset.cartId;
        const qtyEl = row.querySelector(".qty-row span");
        await Api.updateCartItem(cartId, parseInt(qtyEl.textContent) + 1);
        loadCart();
        updateCartBadge();
      })
    );
    container.querySelectorAll(".qty-dec").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const row = e.target.closest(".cart-item");
        const cartId = row.dataset.cartId;
        const qtyEl = row.querySelector(".qty-row span");
        await Api.updateCartItem(cartId, parseInt(qtyEl.textContent) - 1);
        loadCart();
        updateCartBadge();
      })
    );
    container.querySelectorAll(".btn-remove").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        const row = e.target.closest(".cart-item");
        await Api.removeCartItem(row.dataset.cartId);
        loadCart();
        updateCartBadge();
      })
    );
  } catch (err) {
    container.innerHTML = `<p>Could not load your bag: ${err.message}</p>`;
  }
}

loadCart();
updateCartBadge();
