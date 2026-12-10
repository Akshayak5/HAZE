"""
HAZE — Beauty & Cosmetics Retail Management System — Flask API
Connects to MySQL via mysql-connector-python and serves the storefront + admin frontend.

Run:
    pip install -r requirements.txt
    python app.py
Then open http://localhost:5000
"""

import os
import re
import datetime
import secrets
import time
import uuid
import click
import mysql.connector
from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__, static_folder="../frontend", static_url_path="")
app.secret_key = os.environ.get("FLASK_SECRET_KEY", "dev-secret-change-me")

# Product photo uploads (admin). Files are saved inside the frontend folder so
# Flask serves them as /uploads/<name> with no extra routing.
UPLOAD_DIR = os.path.join(app.static_folder, "uploads")
MAX_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MB, matches the hint shown in the admin form
app.config["MAX_CONTENT_LENGTH"] = MAX_IMAGE_BYTES + 512 * 1024  # headroom for multipart overhead

# ---------------------------------------------------------------
# Database connection
# ---------------------------------------------------------------
DB_HOST = os.environ.get("DB_HOST", "localhost")
DB_PORT = int(os.environ.get("DB_PORT", "3306"))
DB_NAME = os.environ.get("DB_NAME", "hazeDB")
DB_USER = os.environ.get("DB_USER", "haze")
DB_PASSWORD = os.environ.get("DB_PASSWORD", "Zxcvbnm@123")


def get_connection():
    return mysql.connector.connect(
        host=DB_HOST,
        port=DB_PORT,
        database=DB_NAME,
        user=DB_USER,
        password=DB_PASSWORD,
    )


@app.cli.command("init-db")
def init_db():
    """Run backend/schema.sql against DB_NAME to (re)create all tables.

    Usage (from the backend/ folder, with DB_* env vars set):
        flask --app app init-db
    """
    schema_path = os.path.join(os.path.dirname(__file__), "schema.sql")
    with open(schema_path, "r", encoding="utf-8") as f:
        sql_text = f.read()

    conn = get_connection()
    cur = conn.cursor()
    # schema.sql has multiple ';'-terminated statements — mysql-connector
    # needs them run one at a time.
    for statement in sql_text.split(";"):
        statement = statement.strip()
        if statement:
            cur.execute(statement)
    conn.commit()
    conn.close()
    click.echo(f"Schema applied to database '{DB_NAME}'.")


def get_dict_cursor(conn):
    """Cursor that returns rows as dicts directly — no manual zipping needed."""
    return conn.cursor(dictionary=True)


def require_admin(req):
    # Admin access now rides on the normal user session: whoever is logged
    # in must be a user with IsAdmin = 1 (see /api/auth/login, which sets
    # session["is_admin"] at login time). There is no separate admin key.
    return bool(session.get("is_admin"))


# ---------------------------------------------------------------
# Static frontend
# ---------------------------------------------------------------
@app.route("/")
def index():
    # Login is the site's entry point. login.html itself redirects to
    # /index.html (the shop) if the visitor already has a session.
    return send_from_directory(app.static_folder, "login.html")


# =================================================================
# AUTH — User Registration & Login
# =================================================================
@app.route("/api/auth/register", methods=["POST"])
def register():
    body = request.get_json(force=True)
    name = body.get("name")
    email = body.get("email")
    password = body.get("password")
    phone = body.get("phone")

    if not all([name, email, password]):
        return jsonify({"error": "name, email and password are required"}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400

    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute("SELECT UserID FROM Users WHERE Email = %s", (email,))
    if cur.fetchone():
        conn.close()
        return jsonify({"error": "An account with that email already exists"}), 409

    password_hash = generate_password_hash(password)
    cur.execute(
        "INSERT INTO Users (Name, Email, PasswordHash, Phone, IsAdmin) VALUES (%s, %s, %s, %s, 0)",
        (name, email, password_hash, phone),
    )
    user_id = cur.lastrowid
    conn.commit()
    conn.close()

    session["user_id"] = user_id
    session["user_name"] = name
    session["is_admin"] = False
    return jsonify({"userId": user_id, "name": name, "email": email}), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    body = request.get_json(force=True)
    email = body.get("email")
    password = body.get("password")

    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        "SELECT UserID, Name, Email, PasswordHash, IsAdmin FROM Users WHERE Email = %s",
        (email,),
    )
    row = cur.fetchone()
    conn.close()

    if not row or not check_password_hash(row["PasswordHash"], password or ""):
        return jsonify({"error": "Invalid email or password"}), 401

    # Plain login endpoint for everyone — there's no separate "admin login".
    # Whether this account happens to be an admin (IsAdmin = 1 in the
    # database) decides whether the session gets admin rights and whether
    # the frontend sends this person to /admin.html afterwards.
    session["user_id"] = row["UserID"]
    session["user_name"] = row["Name"]
    session["is_admin"] = bool(row["IsAdmin"])
    return jsonify(
        {
            "userId": row["UserID"],
            "name": row["Name"],
            "email": row["Email"],
            "isAdmin": bool(row["IsAdmin"]),
        }
    )


@app.route("/api/auth/forgot-password", methods=["POST"])
def forgot_password():
    body = request.get_json(force=True)
    email = body.get("email")
    if not email:
        return jsonify({"error": "email is required"}), 400

    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute("SELECT UserID FROM Users WHERE Email = %s", (email,))
    row = cur.fetchone()

    # Always respond the same way whether or not the email exists, so the
    # form can't be used to probe which emails are registered.
    generic_response = {"message": "If that email has an account, a reset link has been generated."}

    if not row:
        conn.close()
        return jsonify(generic_response)

    token = secrets.token_urlsafe(32)
    expires_at = datetime.datetime.utcnow() + datetime.timedelta(minutes=30)
    write_cur = conn.cursor()
    write_cur.execute(
        "INSERT INTO PasswordResets (UserID, Token, ExpiresAt) VALUES (%s, %s, %s)",
        (row["UserID"], token, expires_at),
    )
    conn.commit()
    conn.close()

    reset_link = f"/reset-password.html?token={token}"
    # NOTE: this project has no email service configured, so the link is
    # returned directly in the API response (and shown on the page) instead
    # of being emailed. In a real deployment, send `reset_link` via email
    # and drop it from the JSON response.
    generic_response["resetLink"] = reset_link
    return jsonify(generic_response)


@app.route("/api/auth/reset-password", methods=["POST"])
def reset_password():
    body = request.get_json(force=True)
    token = body.get("token")
    password = body.get("password")

    if not token or not password:
        return jsonify({"error": "token and password are required"}), 400
    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400

    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        "SELECT ResetID, UserID, ExpiresAt, UsedAt FROM PasswordResets WHERE Token = %s",
        (token,),
    )
    row = cur.fetchone()

    if not row:
        conn.close()
        return jsonify({"error": "This reset link is invalid"}), 400
    if row["UsedAt"] is not None:
        conn.close()
        return jsonify({"error": "This reset link has already been used"}), 400
    if row["ExpiresAt"] < datetime.datetime.utcnow():
        conn.close()
        return jsonify({"error": "This reset link has expired"}), 400

    password_hash = generate_password_hash(password)
    write_cur = conn.cursor()
    write_cur.execute(
        "UPDATE Users SET PasswordHash = %s WHERE UserID = %s",
        (password_hash, row["UserID"]),
    )
    write_cur.execute(
        "UPDATE PasswordResets SET UsedAt = %s WHERE ResetID = %s",
        (datetime.datetime.utcnow(), row["ResetID"]),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "Password updated"})


@app.route("/api/auth/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify({"message": "Logged out"})


@app.route("/api/auth/me", methods=["GET"])
def me():
    if "user_id" not in session:
        return jsonify({"user": None})
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute("SELECT UserID, Name, Email, Phone, IsAdmin FROM Users WHERE UserID = %s", (session["user_id"],))
    row = cur.fetchone()
    conn.close()
    if not row:
        session.clear()
        return jsonify({"user": None})
    return jsonify(
        {
            "user": {
                "userId": row["UserID"],
                "name": row["Name"],
                "email": row["Email"],
                "phone": row["Phone"],
                "isAdmin": bool(row["IsAdmin"]),
            }
        }
    )


# =================================================================
# CATEGORIES — Category Management
# =================================================================
@app.route("/api/categories", methods=["GET"])
def get_categories():
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute("SELECT CategoryID, Name, Slug, Description FROM Categories ORDER BY Name")
    data = cur.fetchall()
    conn.close()
    return jsonify(data)


@app.route("/api/admin/categories", methods=["POST"])
def admin_add_category():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(force=True)
    name = body.get("name")
    slug = body.get("slug")
    if not name or not slug:
        return jsonify({"error": "name and slug are required"}), 400

    conn = get_connection()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO Categories (Name, Slug, Description) VALUES (%s, %s, %s)",
        (name, slug, body.get("description", "")),
    )
    new_id = cur.lastrowid
    conn.commit()
    conn.close()
    return jsonify({"categoryId": new_id}), 201


@app.route("/api/admin/categories/<int:category_id>", methods=["PUT"])
def admin_update_category(category_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(force=True)
    conn = get_connection()
    cur = conn.cursor()
    cur.execute(
        "UPDATE Categories SET Name = %s, Slug = %s, Description = %s WHERE CategoryID = %s",
        (body.get("name"), body.get("slug"), body.get("description", ""), category_id),
    )
    conn.commit()
    updated = cur.rowcount
    conn.close()
    if updated == 0:
        return jsonify({"error": "Category not found"}), 404
    return jsonify({"message": "Category updated"})


@app.route("/api/admin/categories/<int:category_id>", methods=["DELETE"])
def admin_delete_category(category_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM Products WHERE CategoryID = %s AND IsActive = 1", (category_id,))
    if cur.fetchone()[0] > 0:
        conn.close()
        return jsonify({"error": "Category still has active products — reassign them first"}), 400
    cur.execute("DELETE FROM Categories WHERE CategoryID = %s", (category_id,))
    conn.commit()
    conn.close()
    return jsonify({"message": "Category deleted"})


# Average rating + review count per product, joined into the product queries
# so cards and the detail page get them without an extra request per product.
RATING_COLUMNS = "COALESCE(rv.AvgRating, 0) AS AvgRating, COALESCE(rv.ReviewCount, 0) AS ReviewCount"
RATING_JOIN = """
    LEFT JOIN (
        SELECT ProductID, AVG(Rating) AS AvgRating, COUNT(*) AS ReviewCount
        FROM Reviews
        GROUP BY ProductID
    ) rv ON rv.ProductID = p.ProductID
"""


def clean_rating_fields(row):
    """AVG() comes back as a Decimal — turn it into a plain rounded float."""
    row["AvgRating"] = round(float(row["AvgRating"]), 1)
    row["ReviewCount"] = int(row["ReviewCount"])
    return row


# =================================================================
# PRODUCTS — Product Management, Search & Filter
# =================================================================
@app.route("/api/products", methods=["GET"])
def get_products():
    category = request.args.get("category")
    search = request.args.get("search")
    min_price = request.args.get("minPrice")
    max_price = request.args.get("maxPrice")

    query = """
        SELECT p.ProductID, p.Name, p.Brand, p.Description, p.Price, p.Stock, p.ReorderLevel,
               p.CategoryID, c.Name AS CategoryName, p.ImageURL, p.ShadeHex,
               """ + RATING_COLUMNS + """
        FROM Products p
        JOIN Categories c ON c.CategoryID = p.CategoryID
        """ + RATING_JOIN + """
        WHERE p.IsActive = 1
    """
    params = []
    if category:
        query += " AND c.Slug = %s"
        params.append(category)
    if search:
        query += " AND (p.Name LIKE %s OR p.Brand LIKE %s)"
        params.extend([f"%{search}%", f"%{search}%"])
    if min_price:
        query += " AND p.Price >= %s"
        params.append(min_price)
    if max_price:
        query += " AND p.Price <= %s"
        params.append(max_price)
    query += " ORDER BY p.Name"

    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(query, params)
    data = [clean_rating_fields(r) for r in cur.fetchall()]
    conn.close()
    return jsonify(data)


@app.route("/api/products/<int:product_id>", methods=["GET"])
def get_product(product_id):
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        """
        SELECT p.ProductID, p.Name, p.Brand, p.Description, p.Price, p.Stock, p.ReorderLevel,
               p.CategoryID, c.Name AS CategoryName, p.ImageURL, p.ShadeHex,
               """ + RATING_COLUMNS + """
        FROM Products p
        JOIN Categories c ON c.CategoryID = p.CategoryID
        """ + RATING_JOIN + """
        WHERE p.ProductID = %s AND p.IsActive = 1
        """,
        (product_id,),
    )
    data = cur.fetchone()
    conn.close()
    if not data:
        return jsonify({"error": "Product not found"}), 404
    return jsonify(clean_rating_fields(data))


@app.route("/api/admin/products", methods=["POST"])
def admin_add_product():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(force=True)
    required = ["name", "brand", "price", "stock", "categoryId"]
    if any(f not in body for f in required):
        return jsonify({"error": "Missing required fields"}), 400

    conn = get_connection()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO Products (Name, Brand, Description, Price, Stock, ReorderLevel, CategoryID, ImageURL, ShadeHex)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            body["name"], body["brand"], body.get("description", ""), body["price"],
            body["stock"], body.get("reorderLevel", 10), body["categoryId"],
            body.get("imageUrl"), body.get("shadeHex"),
        ),
    )
    new_id = cur.lastrowid
    conn.commit()
    conn.close()
    return jsonify({"productId": new_id}), 201


@app.route("/api/admin/products/<int:product_id>", methods=["PUT"])
def admin_update_product(product_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(force=True)

    conn = get_connection()
    cur = conn.cursor()
    cur.execute(
        """
        UPDATE Products
        SET Name = %s, Brand = %s, Description = %s, Price = %s, Stock = %s, ReorderLevel = %s,
            CategoryID = %s, ImageURL = %s, ShadeHex = %s
        WHERE ProductID = %s
        """,
        (
            body["name"], body["brand"], body.get("description", ""), body["price"],
            body["stock"], body.get("reorderLevel", 10), body["categoryId"],
            body.get("imageUrl"), body.get("shadeHex"), product_id,
        ),
    )
    conn.commit()
    updated = cur.rowcount
    conn.close()
    if updated == 0:
        return jsonify({"error": "Product not found"}), 404
    return jsonify({"message": "Product updated"})


# ---------------------------------------------------------------
# Product photo upload (admin) — "Choose File" in the product form
# ---------------------------------------------------------------
def detect_image_type(head):
    """Look at the file's first bytes rather than trusting its name/extension."""
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    return None


@app.errorhandler(413)
def file_too_large(_e):
    return jsonify({"error": "Image is too large — max 2 MB"}), 413


@app.route("/api/admin/upload-image", methods=["POST"])
def admin_upload_image():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    file = request.files.get("image")
    if not file or not file.filename:
        return jsonify({"error": "No image selected"}), 400

    data = file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        return jsonify({"error": "Image is too large — max 2 MB"}), 413
    ext = detect_image_type(data[:16])
    if not ext:
        return jsonify({"error": "Only JPG, PNG or WebP images are allowed"}), 400

    os.makedirs(UPLOAD_DIR, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.{ext}"
    with open(os.path.join(UPLOAD_DIR, filename), "wb") as out:
        out.write(data)
    return jsonify({"url": f"/uploads/{filename}"}), 201


@app.route("/api/admin/products/<int:product_id>", methods=["DELETE"])
def admin_delete_product(product_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = conn.cursor()
    cur.execute("UPDATE Products SET IsActive = 0 WHERE ProductID = %s", (product_id,))
    conn.commit()
    updated = cur.rowcount
    conn.close()
    if updated == 0:
        return jsonify({"error": "Product not found"}), 404
    return jsonify({"message": "Product removed"})


# =================================================================
# CART — Shopping Cart
# =================================================================
def owner_scope(alias, client_sid=None):
    """Work out WHO owns the cart/orders being touched — decided by the server.

    Logged in  -> scope strictly by Users.UserID from the Flask session cookie.
                  Any sessionId sent by the browser is ignored, so tampering
                  with it can never reveal someone else's data.
    Guest      -> scope by the browser's guest session id, but ONLY rows that
                  have no UserID (guest rows). A guest can never read a row
                  that belongs to an account.

    Returns (where_sql, params, owner_session_id, user_id) or None when there
    is no usable identity.
    """
    uid = session.get("user_id")
    if uid:
        return f"{alias}.UserID = %s", (uid,), f"user_{uid}", uid
    sid = client_sid or request.headers.get("X-Session-Id")
    # "user_<n>" ids are reserved for logged-in accounts; guests can't use them.
    if not sid or sid.startswith("user_"):
        return None
    return f"{alias}.SessionID = %s AND {alias}.UserID IS NULL", (sid,), sid, None


@app.route("/api/cart/<session_id>", methods=["GET"])
def get_cart(session_id):
    scope = owner_scope("ct", session_id)
    if not scope:
        return jsonify({"items": [], "total": 0})
    where, params, _, _ = scope
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        f"""
        SELECT ct.CartID, p.ProductID, p.Name, p.Brand, p.Price, p.ImageURL,
               p.ShadeHex, ct.Quantity, (p.Price * ct.Quantity) AS LineTotal
        FROM Cart ct
        JOIN Products p ON p.ProductID = ct.ProductID
        WHERE {where}
        ORDER BY ct.AddedAt
        """,
        params,
    )
    items = cur.fetchall()
    conn.close()
    total = sum(float(i["LineTotal"]) for i in items)
    return jsonify({"items": items, "total": round(total, 2)})


@app.route("/api/cart", methods=["POST"])
def add_to_cart():
    body = request.get_json(force=True)
    product_id = body.get("productId")
    try:
        quantity = int(body.get("quantity", 1))
    except (TypeError, ValueError):
        quantity = 0

    scope = owner_scope("Cart", body.get("sessionId"))
    if not scope or not product_id or quantity < 1:
        return jsonify({"error": "productId and quantity are required"}), 400
    where, params, owner_sid, user_id = scope

    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        f"SELECT CartID, Quantity FROM Cart WHERE {where} AND ProductID = %s",
        (*params, product_id),
    )
    existing = cur.fetchone()
    cur2 = conn.cursor()
    if existing:
        cur2.execute(
            "UPDATE Cart SET Quantity = %s WHERE CartID = %s",
            (existing["Quantity"] + quantity, existing["CartID"]),
        )
    else:
        cur2.execute(
            "INSERT INTO Cart (SessionID, UserID, ProductID, Quantity) VALUES (%s, %s, %s, %s)",
            (owner_sid, user_id, product_id, quantity),
        )
    conn.commit()
    conn.close()
    return jsonify({"message": "Added to cart"}), 201


@app.route("/api/cart/<int:cart_id>", methods=["PUT"])
def update_cart_item(cart_id):
    body = request.get_json(force=True)
    try:
        quantity = int(body.get("quantity", 1))
    except (TypeError, ValueError):
        return jsonify({"error": "quantity must be a number"}), 400

    scope = owner_scope("Cart")
    if not scope:
        return jsonify({"error": "Cart not found"}), 404
    where, params, _, _ = scope

    conn = get_connection()
    cur = conn.cursor()
    # The ownership check is part of the WHERE clause, so a CartID that
    # belongs to someone else matches nothing.
    if quantity < 1:
        cur.execute(f"DELETE FROM Cart WHERE CartID = %s AND {where}", (cart_id, *params))
    else:
        cur.execute(
            f"UPDATE Cart SET Quantity = %s WHERE CartID = %s AND {where}",
            (quantity, cart_id, *params),
        )
    conn.commit()
    conn.close()
    return jsonify({"message": "Cart updated"})


@app.route("/api/cart/<int:cart_id>", methods=["DELETE"])
def remove_cart_item(cart_id):
    scope = owner_scope("Cart")
    if not scope:
        return jsonify({"error": "Cart not found"}), 404
    where, params, _, _ = scope
    conn = get_connection()
    cur = conn.cursor()
    cur.execute(f"DELETE FROM Cart WHERE CartID = %s AND {where}", (cart_id, *params))
    conn.commit()
    conn.close()
    return jsonify({"message": "Item removed"})


# =================================================================
# REVIEWS — anyone can read; logged-in users can post one review per
# product (posting again edits it — see the UNIQUE key on Reviews)
# =================================================================
@app.route("/api/products/<int:product_id>/reviews", methods=["GET"])
def get_reviews(product_id):
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute("SELECT 1 FROM Products WHERE ProductID = %s AND IsActive = 1", (product_id,))
    if not cur.fetchone():
        conn.close()
        return jsonify({"error": "Product not found"}), 404
    cur.execute(
        """
        SELECT r.ReviewID, r.UserID, r.Rating, r.Comment, r.CreatedAt, u.Name
        FROM Reviews r
        JOIN Users u ON u.UserID = r.UserID
        WHERE r.ProductID = %s
        ORDER BY r.CreatedAt DESC, r.ReviewID DESC
        """,
        (product_id,),
    )
    rows = cur.fetchall()
    conn.close()

    current_user = session.get("user_id")
    reviews = []
    my_review = None
    for r in rows:
        parts = (r["Name"] or "").split()
        item = {
            "reviewId": r["ReviewID"],
            "rating": r["Rating"],
            "comment": r["Comment"],
            "createdAt": r["CreatedAt"].isoformat(),
            # first name only — never expose emails or full names publicly
            "author": parts[0] if parts else "Customer",
            "isMine": current_user is not None and r["UserID"] == current_user,
        }
        if item["isMine"]:
            my_review = {"rating": item["rating"], "comment": item["comment"]}
        reviews.append(item)

    count = len(reviews)
    avg = round(sum(r["rating"] for r in reviews) / count, 1) if count else 0
    return jsonify(
        {"avgRating": avg, "reviewCount": count, "reviews": reviews, "myReview": my_review}
    )


@app.route("/api/products/<int:product_id>/reviews", methods=["POST"])
def submit_review(product_id):
    user_id = session.get("user_id")
    if not user_id:
        return jsonify({"error": "Please log in to write a review"}), 401

    data = request.get_json(silent=True) or {}
    raw_rating = data.get("rating")
    rating = None
    if isinstance(raw_rating, int) and not isinstance(raw_rating, bool):
        rating = raw_rating
    elif isinstance(raw_rating, str) and raw_rating.strip().isdigit():
        rating = int(raw_rating.strip())
    if rating is None or not 1 <= rating <= 5:
        return jsonify({"error": "Rating must be a whole number from 1 to 5"}), 400

    comment = data.get("comment")
    if comment is None:
        comment = ""
    if not isinstance(comment, str):
        return jsonify({"error": "Review text must be text"}), 400
    comment = comment.strip()
    if len(comment) > 1000:
        return jsonify({"error": "Review text can be at most 1000 characters"}), 400

    conn = get_connection()
    cur = conn.cursor()
    cur.execute("SELECT 1 FROM Products WHERE ProductID = %s AND IsActive = 1", (product_id,))
    if not cur.fetchone():
        conn.close()
        return jsonify({"error": "Product not found"}), 404

    cur.execute(
        "SELECT 1 FROM Reviews WHERE UserID = %s AND ProductID = %s", (user_id, product_id)
    )
    already = cur.fetchone() is not None
    cur.execute(
        """
        INSERT INTO Reviews (UserID, ProductID, Rating, Comment)
        VALUES (%s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE Rating = VALUES(Rating), Comment = VALUES(Comment)
        """,
        (user_id, product_id, rating, comment or None),
    )
    conn.commit()
    conn.close()
    if already:
        return jsonify({"message": "Your review was updated"})
    return jsonify({"message": "Thanks for your review!"}), 201


# =================================================================
# WISHLIST — stored per account in the database (login required)
# =================================================================
@app.route("/api/wishlist", methods=["GET"])
def get_wishlist():
    user_id = session.get("user_id")
    if not user_id:
        return jsonify({"error": "Please log in to use your wishlist"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        "SELECT ProductID FROM Wishlist WHERE UserID = %s ORDER BY AddedAt",
        (user_id,),
    )
    ids = [r["ProductID"] for r in cur.fetchall()]
    conn.close()
    return jsonify({"productIds": ids})


@app.route("/api/wishlist/<int:product_id>", methods=["POST"])
def add_to_wishlist(product_id):
    user_id = session.get("user_id")
    if not user_id:
        return jsonify({"error": "Please log in to use your wishlist"}), 401
    conn = get_connection()
    cur = conn.cursor()
    cur.execute("SELECT 1 FROM Products WHERE ProductID = %s AND IsActive = 1", (product_id,))
    if not cur.fetchone():
        conn.close()
        return jsonify({"error": "Product not found"}), 404
    cur.execute(
        "INSERT IGNORE INTO Wishlist (UserID, ProductID) VALUES (%s, %s)",
        (user_id, product_id),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "Added to wishlist"}), 201


@app.route("/api/wishlist/<int:product_id>", methods=["DELETE"])
def remove_from_wishlist(product_id):
    user_id = session.get("user_id")
    if not user_id:
        return jsonify({"error": "Please log in to use your wishlist"}), 401
    conn = get_connection()
    cur = conn.cursor()
    cur.execute(
        "DELETE FROM Wishlist WHERE UserID = %s AND ProductID = %s",
        (user_id, product_id),
    )
    conn.commit()
    conn.close()
    return jsonify({"message": "Removed from wishlist"})


# =================================================================
# CHECKOUT / ORDERS — Order Management + Payment Management
# =================================================================
# -----------------------------------------------------------------
# Shipping address validation (authoritative check; the frontend runs the
# same rules for instant feedback, but this is the one that can't be bypassed)
# -----------------------------------------------------------------
ADDRESS_MIN_LEN = 15
ADDRESS_MAX_LEN = 300
_ADDRESS_ALLOWED = re.compile(r"^[A-Za-z0-9 ,.\-/#()&':]+$")
_ADDRESS_PIN = re.compile(r"(?<![0-9])[1-9][0-9]{5}(?![0-9])")


def validate_address(raw):
    """Return (clean_address, error). error is None when the address is valid."""
    if not isinstance(raw, str):
        return None, "Shipping address is required"

    # Turn line breaks into commas, collapse repeated spaces, trim
    addr = re.sub(r"\s*[\r\n]+\s*", ", ", raw)
    addr = re.sub(r"[ \t]+", " ", addr).strip(" ,")

    if len(addr) < ADDRESS_MIN_LEN:
        return None, f"Address is too short. Include house/flat no., street, area and city (at least {ADDRESS_MIN_LEN} characters)"
    if len(addr) > ADDRESS_MAX_LEN:
        return None, f"Address is too long (maximum {ADDRESS_MAX_LEN} characters)"
    if not _ADDRESS_ALLOWED.match(addr):
        return None, "Address contains unsupported characters. Use letters, numbers and , . - / # ( ) & ' : only"
    if len(re.findall(r"[A-Za-z]{2,}", addr)) < 2:
        return None, "Address must contain real words such as the street, area and city"
    if re.search(r"(.)\1{3,}", addr):
        return None, "Address looks invalid (a character is repeated too many times)"
    if not _ADDRESS_PIN.search(addr):
        return None, "Address must include a valid 6-digit PIN code"
    return addr, None


@app.route("/api/checkout", methods=["POST"])
def checkout():
    body = request.get_json(force=True)
    name = body.get("customerName")
    email = body.get("customerEmail")
    phone = body.get("customerPhone")
    address = body.get("shippingAddress")
    payment_method = body.get("paymentMethod", "COD")

    scope = owner_scope("ct", body.get("sessionId"))
    if not all([scope, name, email, phone, address]):
        return jsonify({"error": "Missing required checkout fields"}), 400
    where, scope_params, session_id, user_id = scope
    if payment_method not in ("COD", "UPI"):
        return jsonify({"error": "paymentMethod must be COD or UPI"}), 400
    address, address_error = validate_address(address)
    if address_error:
        return jsonify({"error": address_error}), 400

    conn = get_connection()
    cur = get_dict_cursor(conn)

    cur.execute(
        f"""
        SELECT ct.CartID, p.ProductID, p.Name, p.Price, p.Stock, ct.Quantity
        FROM Cart ct
        JOIN Products p ON p.ProductID = ct.ProductID
        WHERE {where}
        """,
        scope_params,
    )
    cart_items = cur.fetchall()
    if not cart_items:
        conn.close()
        return jsonify({"error": "Cart is empty"}), 400

    for item in cart_items:
        if item["Quantity"] > item["Stock"]:
            conn.close()
            return jsonify({"error": f"Not enough stock for {item['Name']}"}), 400

    total = sum(float(i["Price"]) * i["Quantity"] for i in cart_items)
    write_cur = conn.cursor()

    try:
        write_cur.execute(
            """
            INSERT INTO Orders (SessionID, UserID, CustomerName, CustomerEmail, CustomerPhone,
                                 ShippingAddress, TotalAmount, Status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'Pending')
            """,
            (session_id, user_id, name, email, phone, address, round(total, 2)),
        )
        order_id = write_cur.lastrowid

        for item in cart_items:
            write_cur.execute(
                """
                INSERT INTO OrderItems (OrderID, ProductID, ProductName, UnitPrice, Quantity)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (order_id, item["ProductID"], item["Name"], item["Price"], item["Quantity"]),
            )
            write_cur.execute(
                "UPDATE Products SET Stock = Stock - %s WHERE ProductID = %s",
                (item["Quantity"], item["ProductID"]),
            )
            write_cur.execute(
                "INSERT INTO InventoryLog (ProductID, ChangeAmount, Reason) VALUES (%s, %s, %s)",
                (item["ProductID"], -item["Quantity"], f"Order #{order_id}"),
            )

        # Payment record. COD stays Pending until delivery; UPI is
        # simulated as paid immediately (no real payment gateway is wired
        # up — the frontend just shows a scannable UPI QR code).
        payment_status = "Pending" if payment_method == "COD" else "Paid"
        transaction_ref = None if payment_method == "COD" else f"TXN{order_id}{int(time.time())}"
        paid_at = None if payment_status == "Pending" else datetime.datetime.utcnow()
        write_cur.execute(
            """
            INSERT INTO Payments (OrderID, Method, Amount, Status, TransactionRef, PaidAt)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (order_id, payment_method, round(total, 2), payment_status, transaction_ref, paid_at),
        )

        write_cur.execute(
            f"DELETE FROM Cart WHERE {where.replace('ct.', '')}", scope_params
        )
        conn.commit()
    except Exception as exc:
        conn.rollback()
        conn.close()
        return jsonify({"error": f"Checkout failed: {exc}"}), 500

    conn.close()
    return jsonify({"orderId": order_id, "total": round(total, 2), "paymentStatus": payment_status}), 201


@app.route("/api/orders/<session_id>", methods=["GET"])
def get_orders_for_session(session_id):
    scope = owner_scope("o", session_id)
    if not scope:
        return jsonify([])
    where, params, _, _ = scope
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        f"SELECT o.OrderID, o.TotalAmount, o.Status, o.OrderDate FROM Orders o WHERE {where} ORDER BY o.OrderDate DESC",
        params,
    )
    orders = cur.fetchall()
    for order in orders:
        cur.execute(
            "SELECT ProductName, UnitPrice, Quantity FROM OrderItems WHERE OrderID = %s",
            (order["OrderID"],),
        )
        order["items"] = cur.fetchall()
    conn.close()
    return jsonify(orders)


@app.route("/api/admin/orders", methods=["GET"])
def admin_get_orders():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        """
        SELECT o.OrderID, o.CustomerName, o.CustomerEmail, o.CustomerPhone, o.ShippingAddress,
               o.TotalAmount, o.Status, o.OrderDate, p.Method AS PaymentMethod, p.Status AS PaymentStatus
        FROM Orders o
        LEFT JOIN Payments p ON p.OrderID = o.OrderID
        ORDER BY o.OrderDate DESC
        """
    )
    orders = cur.fetchall()
    for order in orders:
        cur.execute(
            "SELECT ProductName, UnitPrice, Quantity FROM OrderItems WHERE OrderID = %s",
            (order["OrderID"],),
        )
        order["items"] = cur.fetchall()
    conn.close()
    return jsonify(orders)


@app.route("/api/admin/orders/<int:order_id>", methods=["PUT"])
def admin_update_order_status(order_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(force=True)
    status = body.get("status")
    valid = {"Pending", "Processing", "Shipped", "Delivered", "Cancelled"}
    if status not in valid:
        return jsonify({"error": f"status must be one of {sorted(valid)}"}), 400

    conn = get_connection()
    cur = conn.cursor()
    cur.execute("UPDATE Orders SET Status = %s WHERE OrderID = %s", (status, order_id))
    conn.commit()
    updated = cur.rowcount
    conn.close()
    if updated == 0:
        return jsonify({"error": "Order not found"}), 404
    return jsonify({"message": "Order status updated"})


# =================================================================
# PAYMENTS — Payment Management
# =================================================================
@app.route("/api/admin/payments", methods=["GET"])
def admin_get_payments():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        """
        SELECT pay.PaymentID, pay.OrderID, pay.Method, pay.Amount, pay.Status,
               pay.TransactionRef, pay.PaidAt, o.CustomerName, o.CustomerEmail
        FROM Payments pay
        JOIN Orders o ON o.OrderID = pay.OrderID
        ORDER BY pay.CreatedAt DESC
        """
    )
    data = cur.fetchall()
    conn.close()
    return jsonify(data)


@app.route("/api/admin/payments/<int:payment_id>", methods=["PUT"])
def admin_update_payment(payment_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(force=True)
    status = body.get("status")
    valid = {"Pending", "Paid", "Failed", "Refunded"}
    if status not in valid:
        return jsonify({"error": f"status must be one of {sorted(valid)}"}), 400

    conn = get_connection()
    cur = conn.cursor()
    paid_at = datetime.datetime.utcnow() if status == "Paid" else None
    cur.execute(
        "UPDATE Payments SET Status = %s, PaidAt = %s WHERE PaymentID = %s",
        (status, paid_at, payment_id),
    )
    conn.commit()
    updated = cur.rowcount
    conn.close()
    if updated == 0:
        return jsonify({"error": "Payment not found"}), 404
    return jsonify({"message": "Payment updated"})


# =================================================================
# INVENTORY — Inventory Management
# =================================================================
@app.route("/api/admin/inventory", methods=["GET"])
def admin_get_inventory():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        """
        SELECT p.ProductID, p.Name, p.Brand, p.Stock, p.ReorderLevel,
               CASE WHEN p.Stock <= p.ReorderLevel THEN 1 ELSE 0 END AS LowStock
        FROM Products p
        WHERE p.IsActive = 1
        ORDER BY LowStock DESC, p.Stock ASC
        """
    )
    data = cur.fetchall()
    conn.close()
    return jsonify(data)


@app.route("/api/admin/inventory/<int:product_id>/adjust", methods=["POST"])
def admin_adjust_inventory(product_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(force=True)
    change = int(body.get("changeAmount", 0))
    reason = body.get("reason", "Manual adjustment")
    if change == 0:
        return jsonify({"error": "changeAmount must be non-zero"}), 400

    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute("SELECT Stock FROM Products WHERE ProductID = %s", (product_id,))
    row = cur.fetchone()
    if not row:
        conn.close()
        return jsonify({"error": "Product not found"}), 404
    new_stock = row["Stock"] + change
    if new_stock < 0:
        conn.close()
        return jsonify({"error": "Adjustment would make stock negative"}), 400

    write_cur = conn.cursor()
    write_cur.execute("UPDATE Products SET Stock = %s WHERE ProductID = %s", (new_stock, product_id))
    write_cur.execute(
        "INSERT INTO InventoryLog (ProductID, ChangeAmount, Reason) VALUES (%s, %s, %s)",
        (product_id, change, reason),
    )
    conn.commit()
    conn.close()
    return jsonify({"newStock": new_stock})


@app.route("/api/admin/inventory/<int:product_id>/log", methods=["GET"])
def admin_get_inventory_log(product_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        "SELECT LogID, ChangeAmount, Reason, ChangedAt FROM InventoryLog WHERE ProductID = %s ORDER BY ChangedAt DESC",
        (product_id,),
    )
    data = cur.fetchall()
    conn.close()
    return jsonify(data)


# =================================================================
# CUSTOMERS — Customer Management
# =================================================================
@app.route("/api/admin/customers", methods=["GET"])
def admin_get_customers():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        """
        SELECT u.UserID, u.Name, u.Email, u.Phone, u.CreatedAt,
               COUNT(o.OrderID) AS OrderCount,
               IFNULL(SUM(o.TotalAmount), 0) AS TotalSpent
        FROM Users u
        LEFT JOIN Orders o ON o.UserID = u.UserID
        WHERE u.IsAdmin = 0
        GROUP BY u.UserID, u.Name, u.Email, u.Phone, u.CreatedAt
        ORDER BY TotalSpent DESC
        """
    )
    data = cur.fetchall()
    conn.close()
    return jsonify(data)


@app.route("/api/admin/customers/<int:user_id>", methods=["GET"])
def admin_get_customer_detail(user_id):
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute("SELECT UserID, Name, Email, Phone, CreatedAt FROM Users WHERE UserID = %s", (user_id,))
    customer = cur.fetchone()
    if not customer:
        conn.close()
        return jsonify({"error": "Customer not found"}), 404

    cur.execute(
        "SELECT OrderID, TotalAmount, Status, OrderDate FROM Orders WHERE UserID = %s ORDER BY OrderDate DESC",
        (user_id,),
    )
    customer["orders"] = cur.fetchall()
    conn.close()
    return jsonify(customer)


# =================================================================
# REPORTS — Sales & Reports
# =================================================================
@app.route("/api/admin/reports/summary", methods=["GET"])
def admin_reports_summary():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = conn.cursor()

    cur.execute("SELECT IFNULL(SUM(TotalAmount), 0), COUNT(*) FROM Orders WHERE Status != 'Cancelled'")
    revenue, order_count = cur.fetchone()

    cur.execute("SELECT COUNT(*) FROM Users WHERE IsAdmin = 0")
    customer_count = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM Products WHERE IsActive = 1 AND Stock <= ReorderLevel")
    low_stock_count = cur.fetchone()[0]

    conn.close()
    return jsonify(
        {
            "totalRevenue": float(revenue),
            "totalOrders": order_count,
            "totalCustomers": customer_count,
            "lowStockCount": low_stock_count,
        }
    )


@app.route("/api/admin/reports/top-products", methods=["GET"])
def admin_reports_top_products():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        """
        SELECT oi.ProductName, SUM(oi.Quantity) AS UnitsSold, SUM(oi.Quantity * oi.UnitPrice) AS Revenue
        FROM OrderItems oi
        JOIN Orders o ON o.OrderID = oi.OrderID
        WHERE o.Status != 'Cancelled'
        GROUP BY oi.ProductName
        ORDER BY Revenue DESC
        LIMIT 5
        """
    )
    data = cur.fetchall()
    conn.close()
    return jsonify(data)


@app.route("/api/admin/reports/sales-by-day", methods=["GET"])
def admin_reports_sales_by_day():
    if not require_admin(request):
        return jsonify({"error": "Unauthorized"}), 401
    conn = get_connection()
    cur = get_dict_cursor(conn)
    cur.execute(
        """
        SELECT DATE(OrderDate) AS OrderDay, SUM(TotalAmount) AS Revenue, COUNT(*) AS Orders
        FROM Orders
        WHERE Status != 'Cancelled' AND OrderDate >= DATE_SUB(NOW(), INTERVAL 30 DAY)
        GROUP BY DATE(OrderDate)
        ORDER BY OrderDay ASC
        """
    )
    data = cur.fetchall()
    conn.close()
    return jsonify(data)


if __name__ == "__main__":
    app.run(debug=True, port=5000)