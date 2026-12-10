/* Updates the "Login" nav link once we know who is logged in.
   - Logged out: shows a "Login" link.
   - Logged in:  shows "Hi, <name>" plus a Log out button (which returns to the login page).
   - Admin:      also shows an "Admin dashboard" button (admins only). */
   async function refreshAccountLink() {
    const link = document.getElementById("account-link");
    if (!link) return;
    try {
      const { user } = await Api.getMe();
      if (user) {
        link.textContent = `Hi, ${user.name.split(" ")[0]}`;
        link.href = "#";
        link.onclick = (e) => e.preventDefault();
  
        // Avoid adding the buttons twice if this runs again
        const old = document.getElementById("nav-user-actions");
        if (old) old.remove();
  
        const actions = document.createElement("div");
        actions.id = "nav-user-actions";
        actions.className = "nav-user-actions";
  
        if (user.isAdmin) {
          const dash = document.createElement("a");
          dash.href = "/admin.html";
          dash.className = "nav-action-btn nav-action-admin";
          dash.id = "admin-dashboard-link";
          dash.textContent = "Admin dashboard";
          actions.appendChild(dash);
        }
  
        const logout = document.createElement("button");
        logout.type = "button";
        logout.className = "nav-action-btn";
        logout.id = "logout-link";
        logout.textContent = "Log out";
        logout.addEventListener("click", async () => {
          try {
            await Api.logout();
          } catch (err) {
            /* ignore — we still send them to the login page */
          }
          location.href = "/login.html";
        });
        actions.appendChild(logout);
  
        link.insertAdjacentElement("afterend", actions);
      } else {
        link.textContent = "Login";
        link.href = "/login.html";
      }
    } catch (err) {
      // not logged in / API unavailable — leave default Login link
    }
  }
  
  refreshAccountLink();