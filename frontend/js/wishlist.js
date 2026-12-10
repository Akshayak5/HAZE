/* Wishlist — stored per account in the database (Wishlist table).
   The server decides whose list it is from the login session, so two users
   on the same browser never see each other's hearts. Guests are sent to the
   login page when they try to save something. */

   let wishlistIds = [];
   let wishlistLoggedIn = false;
   
   /* Resolves once the saved ids for the current account have been fetched. */
   const wishlistReady = (async function loadWishlistIds() {
     try {
       const data = await Api.getWishlist();
       wishlistIds = (data.productIds || []).map(Number);
       wishlistLoggedIn = true;
     } catch {
       wishlistIds = [];
       wishlistLoggedIn = false;
     }
     updateWishlistBadge();
     refreshWishlistButtons();
   })();
   
   function getWishlistIds() {
     return wishlistIds.slice();
   }
   
   function isWishlisted(productId) {
     return wishlistIds.includes(Number(productId));
   }
   
   /* Adds/removes a product on the server; resolves to the new "is wishlisted" state. */
   async function toggleWishlist(productId) {
     productId = Number(productId);
     await wishlistReady;
     if (!wishlistLoggedIn) {
       showToast("Please log in to use your wishlist");
       setTimeout(() => (location.href = "/login.html"), 800);
       return isWishlisted(productId);
     }
     const already = isWishlisted(productId);
     if (already) {
       await Api.removeFromWishlist(productId);
       wishlistIds = wishlistIds.filter((id) => id !== productId);
     } else {
       await Api.addToWishlist(productId);
       wishlistIds = [...wishlistIds, productId];
     }
     updateWishlistBadge();
     window.dispatchEvent(new CustomEvent("wishlist-changed"));
     return !already;
   }
   
   function updateWishlistBadge() {
     const badge = document.getElementById("wishlist-count");
     if (badge) badge.textContent = wishlistIds.length;
   }
   
   function paintWishButton(btn, active) {
     btn.classList.toggle("active", active);
     btn.textContent = active ? "♥" : "♡";
     btn.setAttribute("aria-pressed", active);
     btn.setAttribute("aria-label", active ? "Remove from wishlist" : "Add to wishlist");
   }
   
   /* Re-syncs every heart on the page with the saved list. */
   function refreshWishlistButtons(root = document) {
     root.querySelectorAll("[data-wish-id]").forEach((btn) =>
       paintWishButton(btn, isWishlisted(btn.dataset.wishId))
     );
   }
   
   /* Reusable heart button, used on product cards and the product detail page. */
   function wishlistButtonHtml(productId, extraClass = "") {
     const active = isWishlisted(productId);
     return `<button type="button" class="wish-btn ${extraClass} ${active ? "active" : ""}" data-wish-id="${productId}" aria-label="${active ? "Remove from wishlist" : "Add to wishlist"}" aria-pressed="${active}">${active ? "♥" : "♡"}</button>`;
   }
   
   /* Wires up every .wish-btn already in the DOM (call after rendering cards). */
   function bindWishlistButtons(root = document) {
     refreshWishlistButtons(root);
     root.querySelectorAll("[data-wish-id]").forEach((btn) => {
       btn.addEventListener("click", async (e) => {
         e.preventDefault();
         e.stopPropagation();
         try {
           const nowActive = await toggleWishlist(btn.dataset.wishId);
           paintWishButton(btn, nowActive);
           if (wishlistLoggedIn) showToast(nowActive ? "Added to wishlist" : "Removed from wishlist");
         } catch (err) {
           showToast(err.message);
         }
       });
     });
   }
   
   updateWishlistBadge();