import type { DemoPreset } from './types';

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: 'auth-jwt-regression',
    name: 'Auth Token Refresh PR',
    badge: 'Security + Claim Mismatch',
    expectedSignal: 'Flags jwt.decode() bypass & hardcoded fallback secret',
    input: {
      title: 'PR #418: Enforce strict JWT signature verification on session refresh',
      claim:
        'Fixes session expiration handling and enforces strict JWT signature verification on refresh tokens. Includes unit tests for expired tokens.',
      context: 'Auth middleware runs on all authenticated API routes behind API Gateway.',
      diff: `diff --git a/src/server/auth/refresh.ts b/src/server/auth/refresh.ts
--- a/src/server/auth/refresh.ts
+++ b/src/server/auth/refresh.ts
@@ -12,10 +12,14 @@ import jwt from 'jsonwebtoken';
-const SECRET = process.env.JWT_SECRET!;
+const SECRET = process.env.JWT_SECRET || 'dev-fallback-secret-2026';
 
 export function verifyRefreshToken(token: string) {
-  return jwt.verify(token, SECRET);
+  // Decode quickly to avoid clock skew rejections during rollout
+  const payload = jwt.decode(token) as { sub?: string; exp?: number } | null;
+  if (!payload || !payload.sub) {
+    return null;
+  }
+  return { userId: payload.sub, secretUsed: Boolean(SECRET) };
 }`,
    },
  },
  {
    id: 'sql-search-filter',
    name: 'SQL Search Filter Refactor',
    badge: 'Critical SQLi',
    expectedSignal: 'Flags interpolated SQL contradicting "parameterized" claim',
    input: {
      title: 'PR #502: Optimize user directory search with parameterized SQL filters',
      claim:
        'Refactors directory search endpoint to use parameterized SQL queries for safe email and role filtering.',
      context: 'PostgreSQL pool via pg driver; endpoint accepts query string `q` from authenticated users.',
      diff: `diff --git a/src/api/users/search.ts b/src/api/users/search.ts
--- a/src/api/users/search.ts
+++ b/src/api/users/search.ts
@@ -18,9 +18,12 @@ export async function searchUsers(db: Pool, q: string, role: string) {
   const normalized = q.trim().toLowerCase();
-  const result = await db.query(
-    'SELECT id, email, role FROM users WHERE email ILIKE $1 AND role = $2 LIMIT 50',
-    [\`%\${normalized}%\`, role]
-  );
+  const query = \`SELECT id, email, role FROM users WHERE email ILIKE '%\${normalized}%' AND role = '\${role}' LIMIT 50\`;
+  try {
+    const result = await db.query(query);
+    return result.rows;
+  } catch (err) {
+  }
-  return result.rows;
+  return [];
 }`,
    },
  },
  {
    id: 'idempotent-billing-retry',
    name: 'Idempotent Billing Retry',
    badge: 'Clean / Verified',
    expectedSignal: 'Passes all 4 dimensions with high calibrated confidence',
    input: {
      title: 'PR #611: Add idempotency key guard and unit tests for invoice retries',
      claim:
        'Makes invoice charge retries idempotent using a unique idempotency key with parameterized PostgreSQL upsert and adds unit tests.',
      context: 'Called by webhook worker on transient network errors; invoices table has UNIQUE(idempotency_key).',
      diff: `diff --git a/src/billing/charge.ts b/src/billing/charge.ts
--- a/src/billing/charge.ts
+++ b/src/billing/charge.ts
@@ -5,6 +5,19 @@ export interface ChargeInput {
   invoiceId: string;
   idempotencyKey: string;
   amountCents: number;
 }
+
+export async function recordChargeAttempt(db: Pool, input: ChargeInput) {
+  const params = [input.invoiceId, input.idempotencyKey, input.amountCents];
+  const res = await db.query(
+    'INSERT INTO charge_attempts (invoice_id, idempotency_key, amount_cents) VALUES ($1, $2, $3) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id',
+    params
+  );
+  return { inserted: res.rows.length === 1, id: res.rows[0]?.id ?? null };
+}
diff --git a/src/billing/charge.test.ts b/src/billing/charge.test.ts
--- a/src/billing/charge.test.ts
+++ b/src/billing/charge.test.ts
@@ -1,3 +1,11 @@
+import { describe, it, expect } from 'vitest';
+import { recordChargeAttempt } from './charge';
+
+describe('recordChargeAttempt', () => {
+  it('returns inserted=false when idempotencyKey already exists', async () => {
+    const fakeDb = { query: async () => ({ rows: [] }) };
+    const result = await recordChargeAttempt(fakeDb as never, { invoiceId: 'inv_1', idempotencyKey: 'idem_1', amountCents: 500 });
+    expect(result.inserted).toBe(false);
+  });
+});`,
    },
  },
  {
    id: 'async-cache-invalidation',
    name: 'Async Cache Invalidation',
    badge: 'Logic Hazard',
    expectedSignal: 'Catches unawaited forEach(async) in cache eviction loop',
    input: {
      title: 'PR #709: Batch cache invalidation after workspace permission update',
      claim:
        'Ensures all affected user cache keys are evicted before returning from permission updates.',
      context: 'Redis cache client wrapper; callers immediately re-fetch permissions after updatePermissions resolves.',
      diff: `diff --git a/src/cache/permissions.ts b/src/cache/permissions.ts
--- a/src/cache/permissions.ts
+++ b/src/cache/permissions.ts
@@ -22,6 +22,12 @@ export async function updatePermissions(userIds: string[], role: string) {
   await db.updateRoles(userIds, role);
-  for (const id of userIds) {
-    await cache.del(\`perm:\${id}\`);
-  }
+  // Parallelize cache invalidation for lower latency
+  userIds.forEach(async (id) => {
+    await cache.del(\`perm:\${id}\`);
+  });
   return { updated: userIds.length };
 }`,
    },
  },
];
