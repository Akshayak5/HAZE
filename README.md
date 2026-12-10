<div align="center">

# ◈ HAZE

### Beauty & Cosmetics Retail Platform

A full-stack e-commerce platform for a beauty retailer, with a storefront, cart and checkout, wishlist, reviews, an admin dashboard, and a built-in shopping assistant.

![Python](https://img.shields.io/badge/Python-3.9+-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-3.0.3-000000?logo=flask&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8.x-4479A1?logo=mysql&logoColor=white)
![JavaScript](https://img.shields.io/badge/Frontend-Vanilla%20JS-F7DF1E?logo=javascript&logoColor=black)

</div>

---

## Overview

**HAZE** is a beauty and cosmetics retail platform covering the full path from browsing to fulfilment. Customers can search and filter products, save favourites, review purchases, and check out as a guest or a registered user. Admins get a dashboard to manage the catalogue, orders, payments, inventory, customers, and sales reports.

The backend is a single Flask REST API that also serves the frontend, backed by MySQL. The frontend is plain HTML, CSS, and JavaScript, with no framework and no build step, so the whole project runs from one command.

## Table of Contents

- [Features](#features)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Admin Access](#admin-access)
- [API Overview](#api-overview)
- [Security](#security)
- [Limitations and Roadmap](#limitations-and-roadmap)
- [Screenshots](#screenshots)
- [Author](#author)

---

## Features

### Storefront

- **Product browsing** — search by name or brand and filter by category.
- **Product pages** — details, shade swatches, stock status, and average rating with review count.
- **Wishlist** — heart any product to save it to your account, then view or remove items on the wishlist page.
- **Reviews** — logged-in customers can leave a 1–5 star rating with an optional comment. There is one review per product, and submitting again edits it. Reviewers are shown by first name only.
- **Shopping assistant** — a rule-based chat widget that answers shipping, returns, and payment questions and searches products by keyword. It needs no external AI service or API key.

### Cart and Checkout

- **Guest and account carts** — guests use a browser guest ID, logged-in users are tied to their server-side session, and neither can touch the other's cart.
- **Checkout** — shipping details, order summary, and an order confirmation page.
- **Payments** — cash on delivery or UPI. UPI shows a scannable QR code built from a `upi://pay` link. Payments are simulated, as described in [Limitations](#limitations-and-roadmap).

### Accounts

- **Registration and login** — email and password accounts with hashed passwords and session cookies.
- **Password reset** — time-limited, single-use reset links that expire after 30 minutes.

### Admin Dashboard

- **Products** — create, edit, and delete products, including photo upload (JPG, PNG, or WebP up to 2 MB, validated by file contents rather than file name).
- **Categories** — create, edit, and delete categories.
- **Orders** — view all orders and update their status.
- **Payments** — track payment status per order.
- **Inventory** — stock decrements automatically on order. Admins can adjust stock with a logged reason, and low-stock items are flagged.
- **Customers** — registered customers with order count and lifetime spend.
- **Reports** — revenue, order and customer summary, top products, and a 30-day sales table.

---

## Technology Stack

- **Backend** — Python, Flask
- **Database** — MySQL via `mysql-connector-python` (pure Python, no ODBC driver needed)
- **Frontend** — HTML5, CSS3, and vanilla JavaScript
- **Authentication** — Werkzeug password hashing with Flask session cookies

## Project Structure

```text
haze-retail-system/
├── backend/
│   ├── app.py                  # Flask API and static frontend server
│   ├── schema.sql              # MySQL schema and seed data
│   └── requirements.txt
└── frontend/
    ├── index.html              # Storefront
    ├── product.html            # Product details and reviews
    ├── cart.html
    ├── checkout.html
    ├── order-success.html
    ├── wishlist.html
    ├── login.html
    ├── register.html
    ├── forgot-password.html
    ├── reset-password.html
    ├── admin.html              # Admin dashboard
    ├── css/
    │   └── style.css
    ├── js/
    │   ├── api.js              # API client
    │   ├── auth.js
    │   ├── main.js
    │   ├── product.js
    │   ├── cart.js
    │   ├── checkout.js
    │   ├── wishlist.js
    │   ├── chatbot.js
    │   └── admin.js
    └── uploads/                # Admin-uploaded product photos
```

---

## Getting Started

### Prerequisites

- **Python** 3.9 or later
- **MySQL Server** 8.x or a compatible installation
- **pip**

### 1. Clone the repository

```bash
git clone https://github.com/Akshayak5/<repo-name>.git
cd <repo-name>
```

### 2. Create the database

```sql
CREATE DATABASE hazeDB;
```

### 3. Install dependencies

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

On Windows, activate the environment with `.venv\Scripts\activate`.

### 4. Configure the connection

```bash
export DB_HOST=localhost
export DB_PORT=3306
export DB_NAME=hazeDB
export DB_USER=haze
export DB_PASSWORD='your_mysql_password'
export FLASK_SECRET_KEY='a-long-random-string'
```

### 5. Load the schema and sample data

```bash
flask --app app init-db
```

> **Warning:** `schema.sql` drops and recreates every table, so running `init-db` erases existing data. Use it on a fresh database only.

This creates all tables and seeds six categories, sixteen sample products, and one admin account.

### 6. Run the app

```bash
python app.py
```

Open **http://localhost:5000**.

---

## Configuration

All settings are environment variables.

- **`DB_HOST`** — MySQL host. Default `localhost`.
- **`DB_PORT`** — MySQL port. Default `3306`.
- **`DB_NAME`** — Database name. Default `hazeDB`.
- **`DB_USER`** — MySQL user. Default `haze`.
- **`DB_PASSWORD`** — MySQL password.
- **`FLASK_SECRET_KEY`** — Signs the login session cookie. Set a long random value in any shared or deployed environment.

If MySQL runs in Docker, `DB_HOST=localhost` and `DB_PORT=3306` work as long as the container's port 3306 is mapped to the host.

## Admin Access

Admin access depends on the `IsAdmin` flag on the user's row in the database. The seed data includes one admin account:

- **Email** — `admin@haze.com`
- **Password** — `Admin@123`

Sign in on the normal login page and you are sent to the dashboard. **Change this password before using the app beyond a local demo.** To promote an existing account:

```sql
UPDATE Users SET IsAdmin = 1 WHERE Email = 'your@email.com';
```

---

## API Overview

The REST API lives under `/api`. Routes marked **admin** require a logged-in admin session.

```
POST   /api/auth/register                     Register
POST   /api/auth/login                        Log in
POST   /api/auth/logout                       Log out
GET    /api/auth/me                           Current user
POST   /api/auth/forgot-password              Request a reset link
POST   /api/auth/reset-password               Set a new password with a token

GET    /api/categories                        List categories
GET    /api/products                          Search and filter products
GET    /api/products/<id>                     Product details with rating
GET    /api/products/<id>/reviews             Read reviews
POST   /api/products/<id>/reviews             Add or edit your review

GET    /api/cart/<session_id>                 View cart
POST   /api/cart                              Add to cart
PUT    /api/cart/<id>                         Change quantity
DELETE /api/cart/<id>                         Remove item

GET    /api/wishlist                          View wishlist
POST   /api/wishlist/<product_id>             Add to wishlist
DELETE /api/wishlist/<product_id>             Remove from wishlist

POST   /api/checkout                          Place an order
GET    /api/orders/<session_id>               Order history

POST   /api/admin/categories                  Create category                admin
PUT    /api/admin/categories/<id>             Update category                admin
DELETE /api/admin/categories/<id>             Delete category                admin
POST   /api/admin/products                    Create product                 admin
PUT    /api/admin/products/<id>               Update product                 admin
DELETE /api/admin/products/<id>               Delete product                 admin
POST   /api/admin/upload-image                Upload a product photo         admin
GET    /api/admin/orders                      All orders                     admin
PUT    /api/admin/orders/<id>                 Update order status            admin
GET    /api/admin/payments                    All payments                   admin
PUT    /api/admin/payments/<id>               Update payment status          admin
GET    /api/admin/inventory                   Stock levels                   admin
POST   /api/admin/inventory/<id>/adjust       Adjust stock with a reason     admin
GET    /api/admin/inventory/<id>/log          Stock change history           admin
GET    /api/admin/customers                   Customer list                  admin
GET    /api/admin/customers/<id>              Customer details               admin
GET    /api/admin/reports/summary             Revenue and order summary      admin
GET    /api/admin/reports/top-products        Best sellers                   admin
GET    /api/admin/reports/sales-by-day        30-day sales                   admin
```

---

## Security

- **Hashed passwords** — only Werkzeug hashes are stored.
- **Server-side admin checks** — every admin route verifies the session, so hiding links in the UI is not the security boundary.
- **Session-bound carts** — logged-in users are identified only by their server-side session. Any browser-supplied session ID is ignored for them.
- **Upload validation** — product images are checked by file signature and size, and saved under a random file name.
- **Public reviews** — reviewers appear by first name only, and emails are never exposed.
- **Reset tokens** — random, single-use, and valid for 30 minutes.

## Limitations and Roadmap

HAZE is a complete working storefront, but a few things need attention before real-world use:

- **Password reset delivery** — no email service is configured, so the reset link is returned in the API response and shown on the page. Anyone who knows an account's email can reset that password. Send the link by email and remove it from the response before deploying.
- **Simulated payments** — UPI shows a QR code and marks the payment as paid, and cash on delivery stays pending until an admin marks it paid. Integrate a real payment gateway such as Razorpay before handling real transactions.
- **QR code service** — the UPI QR image is generated by a public third-party QR API.
- **Seed images** — sample product images load from an external photo service. Replace them with your own photography through the admin product form.
- **Default credentials** — change the seeded admin password and set a strong `FLASK_SECRET_KEY`.
- **Local server** — the app runs Flask's development server. Use a production WSGI server and HTTPS for deployment.

## Screenshots

Add images to a `docs/screenshots/` folder and link them here.

- **Storefront** — `![Storefront](docs/screenshots/storefront.png)`
- **Product page** — `![Product](docs/screenshots/product.png)`
- **Checkout** — `![Checkout](docs/screenshots/checkout.png)`
- **Admin dashboard** — `![Admin](docs/screenshots/admin.png)`

## Author

**Akshaya K**
GitHub: [@Akshayak5](https://github.com/Akshayak5)