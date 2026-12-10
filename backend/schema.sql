-- ============================================================
-- HAZE — Beauty & Cosmetics Retail Management System
-- MySQL Schema
-- Run:
--     CREATE DATABASE hazeDB;
--     USE hazeDB;
--     (then run the rest of this file, e.g. `mysql -u root -p hazeDB < schema.sql`)
-- ============================================================

SET NAMES utf8mb4;

DROP TABLE IF EXISTS Wishlist;
DROP TABLE IF EXISTS Reviews;
DROP TABLE IF EXISTS PasswordResets;
DROP TABLE IF EXISTS InventoryLog;
DROP TABLE IF EXISTS Payments;
DROP TABLE IF EXISTS OrderItems;
DROP TABLE IF EXISTS Orders;
DROP TABLE IF EXISTS Cart;
DROP TABLE IF EXISTS Products;
DROP TABLE IF EXISTS Categories;
DROP TABLE IF EXISTS Users;

-- ---------- Users (customers + admins) ----------
CREATE TABLE Users (
    UserID       INT AUTO_INCREMENT PRIMARY KEY,
    Name         VARCHAR(150)  NOT NULL,
    Email        VARCHAR(150)  NOT NULL UNIQUE,
    PasswordHash VARCHAR(255)  NOT NULL,
    Phone        VARCHAR(20)   NULL,
    IsAdmin      TINYINT(1)    NOT NULL DEFAULT 0,
    CreatedAt    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------- Password resets (Forgot Password flow) ----------
CREATE TABLE PasswordResets (
    ResetID      INT AUTO_INCREMENT PRIMARY KEY,
    UserID       INT           NOT NULL,
    Token        VARCHAR(128)  NOT NULL UNIQUE,
    ExpiresAt    DATETIME      NOT NULL,
    UsedAt       DATETIME      NULL,
    CreatedAt    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (UserID) REFERENCES Users(UserID) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------- Categories ----------
CREATE TABLE Categories (
    CategoryID   INT AUTO_INCREMENT PRIMARY KEY,
    Name         VARCHAR(100)  NOT NULL UNIQUE,
    Slug         VARCHAR(100)  NOT NULL UNIQUE,
    Description  VARCHAR(500)  NULL
) ENGINE=InnoDB;

-- ---------- Products ----------
-- NOTE on keys: ProductID (PK) is the minimal super key for this table.
-- {ProductID, Name} is also a super key, but a non-minimal one, since
-- ProductID alone already guarantees uniqueness.
CREATE TABLE Products (
    ProductID    INT AUTO_INCREMENT PRIMARY KEY,
    Name         VARCHAR(200)  NOT NULL UNIQUE,  -- alternate key: unique, but not the PK
    Brand        VARCHAR(100)  NOT NULL,
    Description  TEXT          NULL,
    Price        DECIMAL(10,2) NOT NULL CHECK (Price >= 0),
    Stock        INT           NOT NULL DEFAULT 0 CHECK (Stock >= 0),
    ReorderLevel INT           NOT NULL DEFAULT 10,
    CategoryID   INT           NOT NULL,
    ImageURL     VARCHAR(500)  NULL,
    ShadeHex     VARCHAR(7)    NULL,
    IsActive     TINYINT(1)    NOT NULL DEFAULT 1,
    CreatedAt    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (CategoryID) REFERENCES Categories(CategoryID)
) ENGINE=InnoDB;
CREATE INDEX IX_Products_Category ON Products(CategoryID);

-- ---------- Reviews ----------
-- Composite key: (UserID, ProductID) together must be unique, so one user
-- can't leave more than one review on the same product. Neither column is
-- unique on its own -- only the combination is.
CREATE TABLE Reviews (
    ReviewID     INT AUTO_INCREMENT PRIMARY KEY,
    UserID       INT           NOT NULL,
    ProductID    INT           NOT NULL,
    Rating       TINYINT       NOT NULL CHECK (Rating BETWEEN 1 AND 5),
    Comment      VARCHAR(1000) NULL,
    CreatedAt    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY UQ_Review_User_Product (UserID, ProductID),
    FOREIGN KEY (UserID) REFERENCES Users(UserID) ON DELETE CASCADE,
    FOREIGN KEY (ProductID) REFERENCES Products(ProductID) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE INDEX IX_Reviews_Product ON Reviews(ProductID);

-- ---------- Cart (works for guests via SessionID, and logged-in users) ----------
CREATE TABLE Cart (
    CartID       INT AUTO_INCREMENT PRIMARY KEY,
    SessionID    VARCHAR(100)  NOT NULL,
    UserID       INT           NULL,
    ProductID    INT           NOT NULL,
    Quantity     INT           NOT NULL CHECK (Quantity > 0),
    AddedAt      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY UQ_Cart_Session_Product (SessionID, ProductID),
    FOREIGN KEY (UserID) REFERENCES Users(UserID),
    FOREIGN KEY (ProductID) REFERENCES Products(ProductID)
) ENGINE=InnoDB;
CREATE INDEX IX_Cart_Session ON Cart(SessionID);

-- ---------- Wishlist (per account) ----------
CREATE TABLE Wishlist (
    WishlistID   INT AUTO_INCREMENT PRIMARY KEY,
    UserID       INT           NOT NULL,
    ProductID    INT           NOT NULL,
    AddedAt      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY UQ_Wishlist_User_Product (UserID, ProductID),
    FOREIGN KEY (UserID) REFERENCES Users(UserID) ON DELETE CASCADE,
    FOREIGN KEY (ProductID) REFERENCES Products(ProductID) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------- Orders ----------
CREATE TABLE Orders (
    OrderID          INT AUTO_INCREMENT PRIMARY KEY,
    SessionID        VARCHAR(100)  NOT NULL,
    UserID           INT           NULL,
    CustomerName     VARCHAR(150)  NOT NULL,
    CustomerEmail    VARCHAR(150)  NOT NULL,
    CustomerPhone    VARCHAR(20)   NOT NULL,
    ShippingAddress  VARCHAR(500)  NOT NULL,
    TotalAmount      DECIMAL(10,2) NOT NULL,
    Status           VARCHAR(30)   NOT NULL DEFAULT 'Pending',  -- Pending, Processing, Shipped, Delivered, Cancelled
    OrderDate        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (UserID) REFERENCES Users(UserID)
) ENGINE=InnoDB;
CREATE INDEX IX_Orders_Session ON Orders(SessionID);
CREATE INDEX IX_Orders_User ON Orders(UserID);

-- ---------- Order Items ----------
CREATE TABLE OrderItems (
    OrderItemID  INT AUTO_INCREMENT PRIMARY KEY,
    OrderID      INT           NOT NULL,
    ProductID    INT           NOT NULL,
    ProductName  VARCHAR(200)  NOT NULL,
    UnitPrice    DECIMAL(10,2) NOT NULL,
    Quantity     INT           NOT NULL CHECK (Quantity > 0),
    FOREIGN KEY (OrderID) REFERENCES Orders(OrderID),
    FOREIGN KEY (ProductID) REFERENCES Products(ProductID)
) ENGINE=InnoDB;
CREATE INDEX IX_OrderItems_Order ON OrderItems(OrderID);

-- ---------- Payments ----------
CREATE TABLE Payments (
    PaymentID       INT AUTO_INCREMENT PRIMARY KEY,
    OrderID         INT           NOT NULL,
    Method          VARCHAR(30)   NOT NULL,   -- COD, Card, UPI
    Amount          DECIMAL(10,2) NOT NULL,
    Status          VARCHAR(20)   NOT NULL DEFAULT 'Pending', -- Pending, Paid, Failed, Refunded
    TransactionRef  VARCHAR(100)  NULL,
    PaidAt          DATETIME      NULL,
    CreatedAt       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (OrderID) REFERENCES Orders(OrderID)
) ENGINE=InnoDB;
CREATE INDEX IX_Payments_Order ON Payments(OrderID);

-- ---------- Inventory adjustment log ----------
CREATE TABLE InventoryLog (
    LogID         INT AUTO_INCREMENT PRIMARY KEY,
    ProductID     INT           NOT NULL,
    ChangeAmount  INT           NOT NULL,          -- positive = restock, negative = manual deduction
    Reason        VARCHAR(200)  NOT NULL,
    ChangedAt     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ProductID) REFERENCES Products(ProductID)
) ENGINE=InnoDB;
CREATE INDEX IX_InventoryLog_Product ON InventoryLog(ProductID);

-- ============================================================
-- Seed data
-- ============================================================
INSERT INTO Categories (Name, Slug, Description) VALUES
('Lipstick', 'lipstick', 'Mattes, glosses and tinted balms'),
('Foundation', 'foundation', 'Base makeup for every skin tone'),
('Skincare', 'skincare', 'Serums, toners and moisturizers'),
('Eyes', 'eyes', 'Liners, mascara and shadow'),
('Fragrance', 'fragrance', 'Eau de parfum and eau de toilette'),
('Cosmetics', 'cosmetics', 'General makeup essentials and beauty tools');

-- NOTE on ImageURL: these point to loremflickr.com, a tag-based real-photo
-- placeholder service, so the storefront ships with actual product-style
-- photography out of the box. Swap any of them for your own product photos
-- any time via the Admin dashboard's product form (Image URL field) or by
-- updating this column directly.
INSERT INTO Products (Name, Brand, Description, Price, Stock, ReorderLevel, CategoryID, ImageURL, ShadeHex) VALUES
('Velvet Matte Lipstick', 'Bloom & Co.', 'Long-wear matte lipstick with a soft-focus finish.', 649.00, 120, 20, 1, 'https://loremflickr.com/500/500/lipstick,makeup', '#C9184A'),
('Hydra Glow Foundation', 'Lumière', 'Buildable medium coverage with 24hr hydration.', 899.00, 80, 15, 2, 'https://loremflickr.com/500/500/foundation,makeup', '#E3B27E'),
('Vitamin C Serum', 'PureLeaf', 'Brightening serum with 10% vitamin C complex.', 749.00, 100, 15, 3, 'https://loremflickr.com/500/500/serum,skincare', NULL),
('Kohl Eyeliner Pencil', 'Bloom & Co.', 'Smudge-proof kohl liner for a bold eye.', 349.00, 150, 25, 4, 'https://loremflickr.com/500/500/eyeliner,cosmetics', '#241623'),
('Nuit Blanche Eau de Parfum', 'Maison Reve', 'Warm amber and jasmine fragrance, 50ml.', 2499.00, 40, 8, 5, 'https://loremflickr.com/500/500/perfume,bottle', NULL),
('Rosewater Toner', 'PureLeaf', 'Alcohol-free toner that balances and soothes.', 399.00, 90, 15, 3, 'https://loremflickr.com/500/500/toner,skincare', NULL),
('Precision Makeup Brush Set', 'Bloom & Co.', 'A 6-piece brush set covering base, blend, and detail work.', 799.00, 60, 12, 6, 'https://loremflickr.com/500/500/makeupbrush,cosmetics', NULL),
('Satin Kiss Lip Gloss', 'Bloom & Co.', 'High-shine, non-sticky gloss with a hint of tint.', 449.00, 110, 20, 1, 'https://loremflickr.com/500/500/lipgloss,makeup', '#E8879E'),
('Matte Stick Foundation', 'Lumière', 'Travel-friendly stick foundation, full coverage in one swipe.', 999.00, 70, 15, 2, 'https://loremflickr.com/500/500/makeupstick,cosmetics', '#D9A66C'),
('Overnight Repair Night Cream', 'PureLeaf', 'Rich, restorative cream that works while you sleep.', 899.00, 65, 12, 3, 'https://loremflickr.com/500/500/nightcream,skincare', NULL),
('Aloe Soothing Gel', 'PureLeaf', 'Lightweight gel to calm and hydrate irritated skin.', 349.00, 100, 20, 3, 'https://loremflickr.com/500/500/aloevera,skincare', NULL),
('Volumizing Mascara', 'Bloom & Co.', 'Buildable volume and length that lasts all day.', 549.00, 130, 20, 4, 'https://loremflickr.com/500/500/mascara,makeup', '#0B0B0B'),
('Shimmer Eyeshadow Palette', 'Lumière', '9-shade palette moving from soft mattes to duo-chrome shimmer.', 1199.00, 55, 10, 4, 'https://loremflickr.com/500/500/eyeshadow,palette', NULL),
('Citrus Bloom Eau de Toilette', 'Maison Reve', 'Bright bergamot and neroli, 50ml.', 1899.00, 45, 8, 5, 'https://loremflickr.com/500/500/perfume,citrus', NULL),
('Rose Quartz Facial Roller', 'Bloom & Co.', 'Cooling facial roller to de-puff and boost circulation.', 599.00, 75, 12, 6, 'https://loremflickr.com/500/500/facialroller,skincare', NULL),
('Reusable Makeup Remover Pads', 'PureLeaf', 'Set of 8 washable, ultra-soft cotton rounds.', 299.00, 140, 25, 6, 'https://loremflickr.com/500/500/cottonpads,skincare', NULL);

-- ---------- Seeded admin account ----------
-- A ready-to-use admin login so the dashboard works out of the box:
--     email:    admin@haze.com
--     password: Admin@123
-- Logging in with these credentials on the normal login page signs you in
-- as an admin and sends you straight to /admin.html. The password hash
-- below was generated with werkzeug's generate_password_hash('Admin@123').
-- Change this password from the database (or add your own admin user via
-- register + `UPDATE Users SET IsAdmin = 1 WHERE Email = '...';`) before
-- using this in anything beyond a demo.
INSERT INTO Users (Name, Email, PasswordHash, Phone, IsAdmin) VALUES
('Admin', 'admin@haze.com', 'scrypt:32768:8:1$y7rS6mX9F3Rxiv6L$6522a53728af45e703ef25a216fd9d80c514b7506b095e7393cbe506050fc75101c621d7f44eaab9cc2ef6f8dc5807c6bffd3e2f3f288b03ced2e5c3abd41c9e', NULL, 1);