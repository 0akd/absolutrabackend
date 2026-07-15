import { Hono } from 'hono';
import { createClient } from "@libsql/client/web";

type Bindings = {
  TURSO_URL: string;
  TURSO_AUTH_TOKEN: string;
};

export const courses = new Hono<{ Bindings: Bindings }>();

const getDb = (env: Bindings) => {
  return createClient({ url: env.TURSO_URL, authToken: env.TURSO_AUTH_TOKEN });
};

function buildCourseTree(items: any[]) {
  const map = new Map<number, any>();
  const roots: any[] = [];

  items.forEach((item) => {
    map.set(item.id, { ...item, children: [] });
  });

  items.forEach((item) => {
    const node = map.get(item.id)!;
    if (item.parent_id !== null && map.has(item.parent_id)) {
      map.get(item.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  });

  const sortChildren = (nodes: any[]) => {
    nodes.sort((a, b) => (a.position || 0) - (b.position || 0));
    nodes.forEach((n) => sortChildren(n.children));
  };
  sortChildren(roots);
  
  return roots;
}

// GET: Fetch whole tree WITH linked blog content
courses.get('/', async (c) => {
  try {
    const db = getDb(c.env);
    // LEFT JOIN with posts to grab the blog content if linked_blog_id exists
    const result = await db.execute(`
      SELECT c.*, p.content as linked_body 
      FROM course_modules c
      LEFT JOIN posts p ON c.linked_blog_id = p.id
      ORDER BY COALESCE(c.parent_id, -1), c.position ASC, c.created_at ASC
    `);
    
    const tree = buildCourseTree(result.rows);
    return c.json({ success: true, data: tree });
  } catch (err: any) {
    console.error("GET /api/courses Error:", err);
    return c.json({ error: err.message }, 500);
  }
});

// POST: Create new node
courses.post('/', async (c) => {
  try {
    const { title, body, parent_id, position, linked_blog_id, source_url } = await c.req.json();
    if (!title?.trim()) return c.json({ error: 'Title required' }, 400);

    const db = getDb(c.env);
    const result = await db.execute({
      sql: `INSERT INTO course_modules (title, body, parent_id, position, linked_blog_id, source_url) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      args: [title.trim(), body || '', parent_id ?? null, position ?? 0, linked_blog_id ?? null, source_url || '']
    });

    return c.json({ success: true, id: result.rows[0].id }, 201);
  } catch (err: any) {
    console.error("POST /api/courses Error:", err);
    return c.json({ error: err.message }, 500);
  }
});

// PUT: Update node
courses.put('/:id', async (c) => {
  try {
    const id = parseInt(c.req.param('id'));
    const { title, body, position, linked_blog_id, source_url } = await c.req.json();
    
    const updates: string[] = [];
    const args: any[] = [];

    if (title !== undefined) { updates.push('title = ?'); args.push(title.trim()); }
    if (body !== undefined) { updates.push('body = ?'); args.push(body); }
    if (position !== undefined) { updates.push('position = ?'); args.push(position); }
    if (linked_blog_id !== undefined) { updates.push('linked_blog_id = ?'); args.push(linked_blog_id || null); }
    if (source_url !== undefined) { updates.push('source_url = ?'); args.push(source_url); }

    if (updates.length === 0) return c.json({ error: 'No fields to update' }, 400);

    updates.push('updated_at = CURRENT_TIMESTAMP');
    args.push(id);

    const db = getDb(c.env);
    await db.execute({
      sql: `UPDATE course_modules SET ${updates.join(', ')} WHERE id = ?`,
      args: args
    });

    return c.json({ success: true });
  } catch (err: any) {
    console.error("PUT /api/courses Error:", err);
    return c.json({ error: err.message }, 500);
  }
});

// DELETE: Safely delete node AND all infinite descendants recursively
courses.delete('/:id', async (c) => {
  try {
    const id = parseInt(c.req.param('id'));
    const db = getDb(c.env);
    
    await db.execute({
      sql: `
        WITH RECURSIVE descendants AS (
          SELECT id FROM course_modules WHERE id = ?
          UNION ALL
          SELECT c.id FROM course_modules c
          INNER JOIN descendants d ON c.parent_id = d.id
        )
        DELETE FROM course_modules WHERE id IN (SELECT id FROM descendants);
      `,
      args: [id]
    });
    
    return c.json({ success: true });
  } catch (err: any) {
    console.error("DELETE /api/courses Error:", err);
    return c.json({ error: err.message }, 500);
  }
});