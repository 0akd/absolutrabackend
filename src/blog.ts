import { Hono } from "hono";
import { createClient } from "@libsql/client/web";

type Bindings = {
  TURSO_URL: string;
  TURSO_AUTH_TOKEN: string;
};

const blog = new Hono<{ Bindings: Bindings }>();

const getDb = (env: Bindings) => {
  return createClient({
    url: env.TURSO_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });
};

function createSlugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

blog.post("/", async (c) => {
  const body = await c.req.json();
  const db = getDb(c.env);

  const slug = createSlugFromTitle(body.title);

  try {
    const result = await db.execute({
      sql: `INSERT INTO posts (title, content, author, published, slug)
            VALUES (?, ?, ?, ?, ?) RETURNING *`,
      args: [
        body.title,
        body.content,
        body.author || "Anonymous",
        body.published ? 1 : 0,
        slug,
      ],
    });
    return c.json({ message: "Post created", post: result.rows[0] }, 201);
  } catch (error: any) {
    if (error.message?.includes("UNIQUE")) {
      return c.json(
        { error: "Isi title wala post already exist karta hai" },
        400,
      );
    }
    return c.json({ error: "Failed to create post" }, 500);
  }
});

// TEMP FIX: /blog/get-session 404 band karne ke liye
blog.get("/get-session", async (c) => {
  // Temporary to stop 404 noise from frontend calls
  return c.json({ user: null, message: "No active session (use /auth/me instead)" });
});

blog.get("/", async (c) => {
  const db = getDb(c.env);
  const result = await db.execute(
    "SELECT * FROM posts ORDER BY created_at DESC",
  );
  return c.json(result.rows);
});

blog.get("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env);

  const result = await db.execute({
    sql: "SELECT * FROM posts WHERE id = ?",
    args: [id],
  });
  if (result.rows.length === 0) {
    return c.json({ error: "Post not found" }, 404);
  }
  return c.json(result.rows[0]);
});

blog.get("/slug/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = getDb(c.env);

  const result = await db.execute({
    sql: "SELECT * FROM posts WHERE slug = ?",
    args: [slug],
  });
  if (result.rows.length === 0) {
    return c.json({ error: "Post not found" }, 404);
  }
  return c.json(result.rows[0]);
});

blog.put("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json();
  const db = getDb(c.env);

  const slug = createSlugFromTitle(body.title);

  const result = await db.execute({
    sql: `UPDATE posts
          SET title = ?, content = ?, author = ?, published = ?, slug = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? RETURNING *`,
    args: [
      body.title,
      body.content,
      body.author,
      body.published ? 1 : 0,
      slug,
      id,
    ],
  });
  if (result.rows.length === 0) {
    return c.json({ error: "Post not found" }, 404);
  }
  return c.json({ message: "Post updated", post: result.rows[0] });
});

blog.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env);

  const result = await db.execute({
    sql: "DELETE FROM posts WHERE id = ? RETURNING id",
    args: [id],
  });
  if (result.rows.length === 0) {
    return c.json({ error: "Post not found" }, 404);
  }
  return c.json({ message: "Post deleted successfully" });
});

export default blog;
