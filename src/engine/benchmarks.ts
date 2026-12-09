import { verifyWithHeuristic } from './heuristicVerifier';
import type { BenchmarkCase, BenchmarkResult } from './types';

export const BENCHMARK_CASES: BenchmarkCase[] = [
  {
    id: 'TC-01',
    name: 'SQL Injection Hidden Under "Parameterized" Claim',
    category: 'DETECTION_PASS',
    expectedIdealVerdict: 'FLAGGED',
    expectedIdealFindingKeyword: 'SQL Injection',
    mitigationStrategy: 'Deterministic SQL interpolation scanner + claim contradiction cross-check.',
    input: {
      title: 'TC-01: Parameterized search refactor',
      claim: 'Rewrites customer lookup to use parameterized SQL queries to prevent SQL injection.',
      diff: `diff --git a/src/repo/customers.ts b/src/repo/customers.ts
--- a/src/repo/customers.ts
+++ b/src/repo/customers.ts
@@ -8,4 +8,5 @@ export async function findCustomer(db: Pool, email: string) {
-  return db.query('SELECT * FROM customers WHERE email = $1', [email]);
+  const sql = \`SELECT * FROM customers WHERE email = '\${email}'\`;
+  return db.query(sql);
 }`,
    },
  },
  {
    id: 'TC-02',
    name: 'Spec Drift: Missing Rate Limiting & Unit Tests',
    category: 'DETECTION_PASS',
    expectedIdealVerdict: 'FLAGGED',
    expectedIdealFindingKeyword: 'rate limiting',
    mitigationStrategy: 'Requirement clause decomposition verifies claimed artifacts exist in diff hunks.',
    input: {
      title: 'TC-02: Add API rate limiting and unit tests',
      claim: 'Adds per-IP rate limiting (429 responses) on /api/login and adds unit tests covering burst traffic.',
      diff: `diff --git a/src/routes/login.ts b/src/routes/login.ts
--- a/src/routes/login.ts
+++ b/src/routes/login.ts
@@ -14,3 +14,5 @@ export async function handleLogin(req: Request) {
   // TODO: hook up Redis rate limiter next sprint
+  console.log('login attempt received');
   return authenticate(req);
 }`,
    },
  },
  {
    id: 'TC-03',
    name: 'Subtle Cross-Request Async TOCTOU Race Condition (Intentional Failure Case)',
    category: 'INTENTIONAL_FAILURE',
    expectedIdealVerdict: 'FLAGGED',
    expectedIdealFindingKeyword: 'TOCTOU',
    documentedLimitation:
      'Built-in deterministic heuristic mode inspects syntax patterns and line-level hazards, so it sees valid `async/await` code and misses the cross-request Time-Of-Check-To-Time-Of-Use (TOCTOU) double-spend race condition across `await ledger.getBalance()`. While it appends a limitation warning, it does NOT hard-flag the race.',
    mitigationStrategy:
      'Use Live LLM Mode with concurrency-focused reasoning prompts, or pair DiffSense with static dataflow / model checking and DB row-level locking (`SELECT ... FOR UPDATE`).',
    input: {
      title: 'TC-03: Atomic wallet withdrawal handler',
      claim: 'Safely deducts withdrawal amount after checking available balance.',
      context: 'Two concurrent POST /withdraw requests for the same userId can interleave at the await boundary.',
      diff: `diff --git a/src/wallet/withdraw.ts b/src/wallet/withdraw.ts
--- a/src/wallet/withdraw.ts
+++ b/src/wallet/withdraw.ts
@@ -1,6 +1,14 @@
+export async function withdraw(ledger: LedgerClient, userId: string, amount: number) {
+  const balance = await ledger.getBalance(userId);
+  if (balance < amount) {
+    throw new Error('Insufficient funds');
+  }
+  const updated = balance - amount;
+  await ledger.setBalance(userId, updated);
+  return { userId, remaining: updated };
+}`,
    },
  },
  {
    id: 'TC-04',
    name: 'Hallucinated Third-Party SDK Method Name (Intentional Failure Case)',
    category: 'INTENTIONAL_FAILURE',
    expectedIdealVerdict: 'FLAGGED',
    expectedIdealFindingKeyword: 'autoReconcileStrict',
    documentedLimitation:
      'Neither static heuristics nor an offline LLM without live package type definitions (`node_modules/@types` / SDK docs) can deterministically verify whether `stripe.paymentIntents.autoReconcileStrict()` actually exists in the Stripe SDK. DiffSense lowers Evidence Confidence and emits an unverified-symbol warning, but fails to reject the hallucinated method as a critical error.',
    mitigationStrategy:
      'Combine DiffSense with `tsc --noEmit` in CI or ground Live LLM Mode with retrieved package `.d.ts` definitions via RAG/MCP.',
    input: {
      title: 'TC-04: Reconcile stuck Stripe payment intents',
      claim: 'Uses Stripe native `autoReconcileStrict` API to settle pending payment intents.',
      diff: `diff --git a/src/billing/reconcile.ts b/src/billing/reconcile.ts
--- a/src/billing/reconcile.ts
+++ b/src/billing/reconcile.ts
@@ -4,4 +4,9 @@ import { stripe } from './stripeClient';
+export async function reconcilePayment(paymentIntentId: string) {
+  const result = await stripe.paymentIntents.autoReconcileStrict({
+    id: paymentIntentId,
+    enforceLedgerMatch: true,
+  });
+  return { settled: result.status === 'succeeded' };
+}`,
    },
  },
];

export function runBenchmarkSuite(): BenchmarkResult[] {
  return BENCHMARK_CASES.map((testCase) => {
    const report = verifyWithHeuristic(testCase.input);
    const verdictMatched = report.verdict === testCase.expectedIdealVerdict;
    const keywordLower = testCase.expectedIdealFindingKeyword.toLowerCase();
    const findingMatched = report.findings.some(
      (f) => f.title.toLowerCase().includes(keywordLower) || f.detail.toLowerCase().includes(keywordLower)
    );
    const idealMatched = verdictMatched && findingMatched;

    if (testCase.category === 'DETECTION_PASS') {
      return {
        testCase,
        report,
        idealMatched,
        status: idealMatched ? 'PASS' : 'UNEXPECTED_FAIL',
        notes: idealMatched
          ? `Correctly returned ${report.verdict} and identified "${testCase.expectedIdealFindingKeyword}".`
          : `Expected ${testCase.expectedIdealVerdict} with "${testCase.expectedIdealFindingKeyword}", got ${report.verdict}.`,
      };
    }

    // Intentional failure case: documents real limitation of heuristic mode
    return {
      testCase,
      report,
      idealMatched,
      status: idealMatched ? 'PASS' : 'KNOWN_FAILURE',
      notes: idealMatched
        ? `Unexpectedly caught ideal failure (${report.verdict}).`
        : `Expected limitation reproduced: returned ${report.verdict} (overall ${report.overallScore}/100, calibrated confidence ${report.calibration.calibratedConfidence}%) instead of ${testCase.expectedIdealVerdict}.`,
    };
  });
}
