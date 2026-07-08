```txt
npm install
npm run dev
```

```txt
npm run deploy
```

[For generating/synchronizing types based on your Worker configuration run](https://developers.cloudflare.com/workers/wrangler/commands/#types):

```txt
npm run cf-typegen
```

Pass the `CloudflareBindings` as generics when instantiating `Hono`:

```ts
// src/index.ts
const app = new Hono<{ Bindings: CloudflareBindings }>()
```

## Environment Variables

**JWT_SECRET is now HARDCODED directly in `src/index.ts`** (for build-time substitution, no wrangler secret put needed).

For **local development**, use `.env` (loaded by `wrangler dev`).

### Local setup
1. Copy the example:
   ```bash
   cp .env.example .env
   ```

2. Fill in the Turso values.

3. Run:
   ```bash
   npm run dev
   ```

### Production
Just run:
```bash
npm run deploy
```

The hardcoded JWT_SECRET (and Turso from .env.production if using --env) will be used.

`.env` files are gitignored — never commit real secrets.

**To change the JWT secret:** edit the `const JWT_SECRET = "..."` line in `src/index.ts` and redeploy.

