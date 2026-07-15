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

// ------------------------------------------------------------------
// SPECIFIC ROUTES (must be ABOVE wildcard /:id)
// ------------------------------------------------------------------

// Fetch markdown from a URL (GitHub raw or any other)
blog.post("/fetch-md", async (c) => {
  try {
    const { url } = await c.req.json();
    if (!url) return c.json({ error: "URL is required" }, 400);

    let fetchUrl = url;
    // Convert GitHub blob to raw
    if (fetchUrl.includes("github.com") && fetchUrl.includes("/blob/")) {
      fetchUrl = fetchUrl.replace("github.com", "raw.githubusercontent.com").replace("/blob/", "/");
    }

    const response = await fetch(fetchUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch from URL: ${response.status} ${response.statusText}`);
    }
    const text = await response.text();
    return c.json({ content: text });
  } catch (error: any) {
    return c.json({ error: error.message || "Failed to fetch markdown content" }, 500);
  }
});

// List markdown files from a GitHub repo – automatically uses the default branch
blog.get("/github-files", async (c) => {
  try {
    const owner = c.req.query("owner") || "0akd";
    const repo = c.req.query("repo") || "blog";
    const branch = c.req.query("branch"); // optional override

    // If no branch is given, fetch the repo's default branch
    let defaultBranch = branch;
    if (!defaultBranch) {
      const repoInfo = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers: { "User-Agent": "Absolutra-Admin-Panel" }
      });
      if (!repoInfo.ok) {
        const err = await repoInfo.text();
        throw new Error(`Failed to get repo info: ${repoInfo.status} - ${err}`);
      }
      const repoData = await repoInfo.json();
      defaultBranch = repoData.default_branch || "main";
    }

    // Fetch the tree recursively
    const treeUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${defaultBranch}?recursive=1`;
    const response = await fetch(treeUrl, {
      headers: { "User-Agent": "Absolutra-Admin-Panel" }
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`GitHub API error (${response.status}): ${err}`);
    }

    const data = await response.json();
    // Filter for markdown files and format them
    const mdFiles = data.tree
      .filter((item: any) => item.type === "blob" && item.path.endsWith(".md"))
      .map((item: any) => {
        const parts = item.path.split("/");
        const name = parts.pop();
        const dir = parts.length > 0 ? parts.join("/") + "/" : "/";
        return {
          path: item.path,
          name,
          dir,
          url: `https://raw.githubusercontent.com/${owner}/${repo}/${defaultBranch}/${item.path}`
        };
      });

    return c.json(mdFiles);
  } catch (error: any) {
    return c.json({ error: error.message || "Could not load GitHub files" }, 500);
  }
});

// Get a post by its slug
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

// ------------------------------------------------------------------
// WILDCARD ROUTES (must be LAST)
// ------------------------------------------------------------------

blog.post("/", async (c) => {
  const body = await c.req.json();
  const db = getDb(c.env);
  const slug = createSlugFromTitle(body.title);

  try {
    const result = await db.execute({
      sql: `INSERT INTO posts (title, content, author, published, slug, description, tags, source_url)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      args: [
        body.title,
        body.content,
        body.author || "Anonymous",
        body.published ? 1 : 0,
        slug,
        body.description || "",
        body.tags || "",
        body.source_url || "",
      ],
    });
    return c.json({ message: "Post created", post: result.rows[0] }, 201);
  } catch (error: any) {
    if (error.message?.includes("UNIQUE")) {
      return c.json({ error: "A post with this title already exists" }, 400);
    }
    return c.json({ error: "Failed to create post" }, 500);
  }
});

// Temporary fix for /blog/get-session (can be removed)
blog.get("/get-session", async (c) => {
  return c.json({ user: null, message: "No active session (use /auth/me instead)" });
});

blog.get("/", async (c) => {
  const db = getDb(c.env);
  const result = await db.execute("SELECT * FROM posts ORDER BY created_at DESC");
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

blog.put("/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json();
  const db = getDb(c.env);
  const slug = createSlugFromTitle(body.title);

  const result = await db.execute({
    sql: `UPDATE posts
          SET title = ?, content = ?, author = ?, published = ?, slug = ?,
              description = ?, tags = ?, source_url = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? RETURNING *`,
    args: [
      body.title,
      body.content,
      body.author,
      body.published ? 1 : 0,
      slug,
      body.description || "",
      body.tags || "",
      body.source_url || "",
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