import { Hono } from "hono";
import { cors } from "hono/cors";
import { createClient } from "@libsql/client/web";
import blogRouter from "./blog";
import { hashPassword, verifyPassword, signJWT, verifyJWT, extractBearerToken, type JwtUser } from "./auth";
import { courses } from "./courses";

type Bindings = {
  TURSO_URL: string;
  TURSO_AUTH_TOKEN: string;
  JWT_SECRET?: string;
};

const app = new Hono<{ Bindings: Bindings }>();

// 🚀 FIXED: Changed '*' to '/*' to apply to all nested routes (like /api/courses)
// 🚀 FIXED: Removed exposeHeaders: ['*'] which breaks the spec when credentials: true
app.use('/*', cors({
  origin: (origin) => origin || '*', 
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'Accept'], 
  maxAge: 86400,
  credentials: true,
}));

const getDb = (env: Bindings) => createClient({ url: env.TURSO_URL, authToken: env.TURSO_AUTH_TOKEN });
const getJwtSecret = (env: Bindings) => env.JWT_SECRET || "absolutra-jwt-secret-2026-hardcoded";

app.post("/auth/register", async (c) => {
  const isForm = (c.req.header("Content-Type") || "").includes("application/x-www-form-urlencoded");
  
  let email = "", password = "", redirectSuccess = "", redirectError = "";

  if (isForm) {
    const body = await c.req.parseBody();
    email = String(body.email || "");
    password = String(body.password || "");
    redirectSuccess = String(body.redirect_success || "");
    redirectError = String(body.redirect_error || "");
  } else {
    const body = await c.req.json();
    email = body.email;
    password = body.password;
  }

  try {
    if (!email || !password) throw new Error("Missing credentials");

    const db = getDb(c.env);
    const existing = await db.execute({ sql: "SELECT id FROM users WHERE email = ?", args: [email.toLowerCase()] });
    if (existing.rows.length > 0) throw new Error("Email already registered");

    const result = await db.execute({
      sql: `INSERT INTO users (email, password_hash) VALUES (?, ?) RETURNING id, email`,
      args: [email.toLowerCase(), await hashPassword(password)],
    });

    const user: JwtUser = { id: Number(result.rows[0].id), email: String(result.rows[0].email) };
    const token = await signJWT(user, getJwtSecret(c.env));

    if (isForm && redirectSuccess) {
      const url = new URL(redirectSuccess);
      url.searchParams.set("token", token);
      return c.redirect(url.toString());
    }
    return c.json({ message: "Created", token, user }, 201);
  } catch (err: any) {
    if (isForm && redirectError) return c.redirect(`${redirectError}?error=${encodeURIComponent(err.message)}`);
    return c.json({ error: err.message }, 400);
  }
});

app.post("/auth/login", async (c) => {
  const isForm = (c.req.header("Content-Type") || "").includes("application/x-www-form-urlencoded");
  
  let email = "", password = "", redirectSuccess = "", redirectError = "";

  if (isForm) {
    const body = await c.req.parseBody();
    email = String(body.email || "");
    password = String(body.password || "");
    redirectSuccess = String(body.redirect_success || "");
    redirectError = String(body.redirect_error || "");
  } else {
    const body = await c.req.json();
    email = body.email;
    password = body.password;
  }

  try {
    if (!email || !password) throw new Error("Missing credentials");

    const db = getDb(c.env);
    const result = await db.execute({ sql: "SELECT * FROM users WHERE email = ?", args: [email.toLowerCase()] });
    
    if (result.rows.length === 0) throw new Error("Invalid email or password");
    
    const ok = await verifyPassword(password, String(result.rows[0].password_hash));
    if (!ok) throw new Error("Invalid email or password");

    const user: JwtUser = { id: Number(result.rows[0].id), email: String(result.rows[0].email) };
    const token = await signJWT(user, getJwtSecret(c.env));

    if (isForm && redirectSuccess) {
      const url = new URL(redirectSuccess);
      url.searchParams.set("token", token);
      return c.redirect(url.toString());
    }
    return c.json({ message: "Success", token, user });
  } catch (err: any) {
    if (isForm && redirectError) return c.redirect(`${redirectError}?error=${encodeURIComponent(err.message)}`);
    return c.json({ error: err.message }, 401);
  }
});

app.post("/auth/logout", (c) => c.json({ success: true }));

app.get("/auth/me", async (c) => {
  let token = extractBearerToken(c.req.header("Authorization"));
  if (!token) return c.json({ user: null });
  const user = await verifyJWT(token, getJwtSecret(c.env));
  return c.json({ user: user ? { id: user.id, email: user.email } : null });
});

app.route("/blog", blogRouter);
app.route('/api/courses', courses);

app.get("/", (c) => c.text("Backend is running!"));

export default app;