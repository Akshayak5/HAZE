const params = new URLSearchParams(location.search);
const productId = params.get("id");
let quantity = 1;

async function loadProduct() {
  const container = document.getElementById("product-detail");
  if (!productId) {
    container.innerHTML = "<p>No product specified.</p>";
    return;
  }
  try {
    const p = await Api.getProduct(productId);
    container.innerHTML = `
      <div class="product-detail">
        <div class="product-thumb">
          ${
            p.ImageURL
              ? `<img src="${p.ImageURL}" alt="${p.Name}" onerror="this.remove()">`
              : ""
          }
          <span class="product-thumb-fallback">${p.Name}</span>
          ${p.ShadeHex ? `<span class="shade-dot" style="background:${p.ShadeHex}"></span>` : ""}
        </div>
        <div class="detail-info">
          <span class="product-brand">${p.Brand} · ${p.CategoryName}</span>
          <h1>${p.Name}</h1>
          <a href="#reviews" class="rating-link" id="detail-rating">${ratingLineHtml(p.AvgRating, p.ReviewCount)}</a>
          <p>${p.Description || ""}</p>
          <div class="detail-price">${formatPrice(p.Price)}</div>
          <p class="stock-note">${p.Stock > 0 ? `${p.Stock} in stock` : "Out of stock"}</p>
          <div class="qty-row">
            <button id="qty-minus" aria-label="Decrease quantity">–</button>
            <span id="qty-value">1</span>
            <button id="qty-plus" aria-label="Increase quantity">+</button>
          </div>
          <div style="display:flex; gap:10px;">
            <button class="btn btn-primary" id="add-to-cart-btn" ${p.Stock < 1 ? "disabled" : ""}>
              Add to bag
            </button>
            ${wishlistButtonHtml(p.ProductID, "wish-btn-detail")}
          </div>
        </div>
      </div>
      <section class="reviews" id="reviews">
        <h2>Ratings &amp; reviews</h2>
        <div id="reviews-body"><p class="reviews-empty">Loading reviews…</p></div>
      </section>
    `;

    bindWishlistButtons(container);
    loadReviews();

    document.getElementById("qty-minus").addEventListener("click", () => {
      quantity = Math.max(1, quantity - 1);
      document.getElementById("qty-value").textContent = quantity;
    });
    document.getElementById("qty-plus").addEventListener("click", () => {
      quantity = Math.min(p.Stock, quantity + 1);
      document.getElementById("qty-value").textContent = quantity;
    });
    document.getElementById("add-to-cart-btn").addEventListener("click", async () => {
      try {
        await Api.addToCart(p.ProductID, quantity);
        showToast(`Added ${quantity} × ${p.Name} to your bag`);
        updateCartBadge();
      } catch (err) {
        showToast(err.message);
      }
    });
  } catch (err) {
    container.innerHTML = `<p>Could not load product: ${err.message}</p>`;
  }
}

/* ---------- Reviews ---------- */
function formatReviewDate(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function reviewFormHtml(user, mine) {
  if (!user) {
    return `
      <div class="review-form review-login-prompt">
        <h3>Write a review</h3>
        <p><a href="/login.html">Log in</a> to share your thoughts on this product.</p>
      </div>`;
  }
  const stars = [5, 4, 3, 2, 1]
    .map(
      (n) => `
        <input type="radio" name="rating" id="star-${n}" value="${n}" ${mine && mine.rating === n ? "checked" : ""}>
        <label for="star-${n}" title="${n} star${n > 1 ? "s" : ""}"><span class="sr-only">${n} star${n > 1 ? "s" : ""}</span>★</label>`
    )
    .join("");
  return `
    <form class="review-form" id="review-form" novalidate>
      <h3>${mine ? "Edit your review" : "Write a review"}</h3>
      <div class="star-input" role="radiogroup" aria-label="Your rating">${stars}</div>
      <label for="review-comment">Your review <span class="optional">(optional)</span></label>
      <textarea id="review-comment" rows="4" maxlength="1000" placeholder="What did you like or dislike? How did it wear, smell, feel?">${escapeHtml(
        mine ? mine.comment : ""
      )}</textarea>
      <div class="review-form-foot">
        <span class="char-count" id="review-char-count">0 / 1000</span>
        <button type="submit" class="btn btn-primary" id="review-submit">${mine ? "Update review" : "Submit review"}</button>
      </div>
    </form>`;
}

function reviewListHtml(reviews) {
  if (!reviews.length) {
    return `<p class="reviews-empty">No reviews yet — be the first to share one.</p>`;
  }
  return reviews
    .map(
      (r) => `
      <article class="review">
        <div class="review-head">
          ${starsHtml(r.rating)}
          <strong>${escapeHtml(r.author)}</strong>
          ${r.isMine ? `<span class="review-badge">Your review</span>` : ""}
          <span class="review-date">${formatReviewDate(r.createdAt)}</span>
        </div>
        ${r.comment ? `<p class="review-comment">${escapeHtml(r.comment)}</p>` : ""}
      </article>`
    )
    .join("");
}

async function loadReviews() {
  const body = document.getElementById("reviews-body");
  if (!body) return;
  try {
    const [data, me] = await Promise.all([
      Api.getReviews(productId),
      Api.getMe().catch(() => ({ user: null })),
    ]);

    // keep the rating line next to the title in sync with the latest data
    const headline = document.getElementById("detail-rating");
    if (headline) headline.innerHTML = ratingLineHtml(data.avgRating, data.reviewCount);

    body.innerHTML = `
      <div class="reviews-layout">
        <div class="reviews-summary">
          <div class="reviews-big">${data.reviewCount ? data.avgRating.toFixed(1) : "–"}</div>
          ${starsHtml(data.avgRating)}
          <div class="reviews-total">${data.reviewCount} review${data.reviewCount === 1 ? "" : "s"}</div>
        </div>
        <div class="reviews-main">
          ${reviewFormHtml(me.user, data.myReview)}
          <div class="review-list">${reviewListHtml(data.reviews)}</div>
        </div>
      </div>`;

    bindReviewForm();
  } catch (err) {
    body.innerHTML = `<p class="reviews-empty">Could not load reviews: ${escapeHtml(err.message)}</p>`;
  }
}

function bindReviewForm() {
  const form = document.getElementById("review-form");
  if (!form) return;
  const comment = document.getElementById("review-comment");
  const counter = document.getElementById("review-char-count");
  const updateCount = () => (counter.textContent = `${comment.value.length} / 1000`);
  comment.addEventListener("input", updateCount);
  updateCount();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const picked = form.querySelector('input[name="rating"]:checked');
    if (!picked) {
      showToast("Please choose a star rating");
      return;
    }
    const btn = document.getElementById("review-submit");
    btn.disabled = true;
    try {
      const res = await Api.submitReview(productId, {
        rating: Number(picked.value),
        comment: comment.value,
      });
      showToast(res.message);
      await loadReviews();
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
    }
  });
}

/* ---------- Back button ---------- */
document.getElementById("back-btn").addEventListener("click", (e) => {
  // If the visitor came from another page on this site, return to it
  // (keeps their filters/scroll). Otherwise the link goes to the shop.
  if (document.referrer && new URL(document.referrer).origin === location.origin) {
    e.preventDefault();
    history.back();
  }
});

loadProduct();
updateCartBadge();