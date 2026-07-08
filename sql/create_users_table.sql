-- Run this in your Turso database (turso db shell <db-name> or via libsql client / Turso dashboard)
-- Creates the users table for email + password JWT authentication

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Optional: index for faster lookups (email is already unique so covered)
-- CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- After creating, you can register users via the /auth/register endpoint.
-- Existing posts table is assumed to already exist for the blog.
