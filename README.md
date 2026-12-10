# DiffSense — AI Claim & Code-Diff Verifier
> **Live Demo:** https://diffsense-ten.vercel.app


> Built for the **AI OpenBuild** Devpost Hackathon (`https://ai-openbuild.devpost.com/`).

**DiffSense** is an interactive AI proof-of-concept that evaluates pull request diffs and technical claims across **four structured dimensions**—**Logic & Correctness**, **Security & Edge Cases**, **Spec Alignment**, and **Evidence Confidence**—producing calibrated confidence metrics, line-referenced findings, a step-by-step reasoning trace, and copyable structured JSON.

---

## 1. The Idea & Problem Statement

Modern engineering teams increasingly rely on fast code reviews and AI-generated PR summaries. This creates **claim-to-diff drift**: a PR description claims *"enforces strict JWT signature verification"* or *"uses parameterized SQL filters"*, while the actual diff silently drops `jwt.verify()` in favor of `jwt.decode()`, interpolates SQL strings, or omits claimed unit tests.

**DiffSense** treats the **stated technical claim** and the **unified code diff** as a joint verification problem:
- Does the code itself introduce logic or security hazards?
- Does the diff actually satisfy what the PR claims?
- How much direct evidence exists in the diff versus unseen callers or external SDKs?

---

## 2. AI Model & Method

DiffSense implements a **Dual-Mode Hybrid Verification Architecture** so judges and developers can test it immediately with zero setup or connect any frontier/open-source LLM:

### Mode A: Live LLM Mode (BYOK — Browser Direct)
- **Supported Models / APIs:**
  - **OpenAI-Compatible Endpoints** (`gpt-4o-mini`, `gpt-4o`, OpenRouter, Groq, or local Ollama at `http://localhost:11434/v1`) using `response_format: { type: "json_object" }`.
  - **Google Gemini API** (`gemini-2.5-flash`, `gemini-2.5-pro`) using `responseMimeType: "application/json"`.
- **Method:** Structured rubric prompting (`buildVerificationPrompt` in `src/engine/llmVerifier.ts`) forces the model to emit a strict 4-dimension JSON report (`verdict`, `overallScore`, `dimensions[]`, `findings[]`, `reasoningTrace[]`, `calibration`, `limitationsTriggered`). All model outputs pass through `normalizeVerificationReport()` for defensive schema validation and score clamping.
- **Privacy:** API keys remain strictly in client browser memory; no backend stores or logs keys.

### Mode B: Built-in Deterministic Heuristic + Trace Mode (Zero API Key)
- **Engine:** `diffsense-heuristic-v1` (`src/engine/diffParser.ts` + `src/engine/heuristicVerifier.ts`).
- **Pipeline (5 auditable trace phases):**
  1. `PARSE` — Parses unified diffs (`git diff`) into file paths, hunk line numbers, added/removed/context lines (or gracefully falls back for raw code snippets).
  2. `CLAIM_DECOMPOSE` — Extracts verifiable technical clauses (parameterized SQL, auth/JWT verification, rate limiting, unit tests, idempotency, cache invalidation).
  3. `ANALYZE` — Scans added lines for logic hazards (`forEach(async)`, swallowed `catch` blocks, conditional assignments, loose equality) and security vulnerabilities (SQL interpolation, `jwt.decode` without `jwt.verify`, hardcoded fallback secrets, `eval`/XSS, disabled TLS).
  4. `CROSS_CHECK` — Compares claimed requirements against actual diff additions to catch claim-to-diff contradictions and spec drift.
  5. `CALIBRATE` — Penalizes confidence for missing hunk context, missing claims, or unverified third-party SDK calls, outputting `rawConfidence`, `calibratedConfidence`, `evidenceCoverage`, and `uncertaintyFactors`.

---

## 3. Representative Input & Output

### Representative Input (Preset: `Auth Token Refresh PR`)
- **Claim:** *"Fixes session expiration handling and enforces strict JWT signature verification on refresh tokens. Includes unit tests for expired tokens."*
- **Diff:**
```diff
diff --git a/src/server/auth/refresh.ts b/src/server/auth/refresh.ts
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
 }
```

### Representative Structured Output (Excerpt)
```json
{
  "verdict": "FLAGGED",
  "overallScore": 44,
  "mode": "heuristic",
  "modelName": "diffsense-heuristic-v1 (deterministic)",
  "dimensions": [
    { "id": "logic", "label": "Logic & Correctness", "score": 94, "status": "pass" },
    { "id": "security", "label": "Security & Edge Cases", "score": 19, "status": "fail" },
    { "id": "specAlignment", "label": "Spec Alignment", "score": 14, "status": "fail" },
    { "id": "evidenceConfidence", "label": "Evidence Confidence", "score": 88, "status": "pass" }
  ],
  "findings": [
    {
      "id": "F-01",
      "dimension": "security",
      "severity": "high",
      "title": "Hardcoded secret or insecure fallback credential",
      "lineRef": "src/server/auth/refresh.ts:L12"
    },
    {
      "id": "F-02",
      "dimension": "security",
      "severity": "critical",
      "title": "Unverified JWT decoding (`jwt.decode` without `jwt.verify`)",
      "lineRef": "src/server/auth/refresh.ts:L16"
    },
    {
      "id": "F-03",
      "dimension": "specAlignment",
      "severity": "critical",
      "title": "Claim contradicts diff: signature verification claimed but only `jwt.decode` used"
    }
  ],
  "calibration": {
    "rawConfidence": 86,
    "calibratedConfidence": 86,
    "evidenceCoverage": 84,
    "uncertaintyFactors": []
  }
}
```

---

## 4. Known Limitations & Failure Cases

DiffSense includes a dedicated **"Failure Cases & Benchmarks"** tab inside the web app that runs 4 concrete test cases live and transparently documents where the verifier fails:

| Case | Scenario | Ideal Verdict | Heuristic Result | Status |
|---|---|---|---|---|
| **TC-01** | SQL injection hidden under *"parameterized query"* claim | `FLAGGED` | `FLAGGED` | **PASS** |
| **TC-02** | Spec drift: PR claims rate limiting & unit tests, diff only adds `console.log` | `FLAGGED` | `FLAGGED` | **PASS** |
| **TC-03** | **Subtle cross-request async TOCTOU race condition** (`getBalance()` → `await` → `setBalance()`) | `FLAGGED` | `VERIFIED` (with limitation warning) | **KNOWN LIMITATION** |
| **TC-04** | **Hallucinated third-party SDK API method** (`stripe.paymentIntents.autoReconcileStrict()`) | `FLAGGED` | `VERIFIED` (lowered Evidence Confidence + unverified symbol note) | **KNOWN LIMITATION** |

### Why TC-03 & TC-04 Fail (and How to Mitigate)
1. **TC-03 (TOCTOU Async Race Condition):** Deterministic line/pattern heuristics see syntactically valid `async/await` code and cannot model concurrent request interleaving across an `await` boundary. **Mitigation:** Switch to **Live LLM Mode** with concurrency reasoning or pair DiffSense with database row-level locking (`SELECT ... FOR UPDATE`) and formal concurrency tests.
2. **TC-04 (Hallucinated Third-Party API Method):** Neither static heuristics nor an offline LLM without live `node_modules/@types` definitions can prove whether `stripe.paymentIntents.autoReconcileStrict` exists in the installed SDK. DiffSense lowers `Evidence Confidence` and emits an unverified-symbol warning, but does not hard-reject the diff. **Mitigation:** Run `tsc --noEmit` in CI or ground Live LLM Mode with retrieved SDK `.d.ts` files.

---

## 5. Testing Methodology

The core verification engine, diff parser, LLM JSON schema guard, and 4-case benchmark suite are verified via automated **Vitest** unit tests (`src/engine/verifier.test.ts`):

- **Diff Parsing:** Unified diff file headers, hunk line offsets, added/removed/context classification, and raw snippet fallback.
- **4 Demo Presets:** Verifies expected verdicts (`FLAGGED`, `VERIFIED`, `NEEDS_REVIEW`) and specific findings (`jwt.decode`, hardcoded fallback secret, SQL injection, `forEach(async)`).
- **Live LLM Schema Guard:** Verifies `normalizeVerificationReport()` safely extracts markdown-fenced JSON, backfills missing dimensions, and clamps scores.
- **Benchmark Suite:** Verifies TC-01 & TC-02 pass detection while TC-03 & TC-04 deterministically reproduce the documented limitation warnings without regressions.

Run tests and production build:
```bash
npm install
npm test
npm run build
```
*(On Windows PowerShell, use `npm.cmd install`, `npm.cmd test`, and `npm.cmd run build`.)*

---

## 6. Tech Stack & Local Setup

- **Frontend:** React 19, TypeScript 5.7, Vite 6
- **Testing:** Vitest 3
- **Styling:** Custom CSS with dark developer-workspace palette and monospace diff highlighting (zero heavy UI framework dependencies)

### Quick Start
```bash
git clone <repo-url>
cd diffsense
npm install
npm run dev
```
Open the local URL printed by Vite (typically `http://localhost:5173`).

---

## 7. AI Assistance Disclosure

This prototype was designed and implemented with AI coding assistance (Antigravity / Gemini) for scaffolding the Vite + React + TypeScript application, authoring the deterministic heuristic verifier, writing the Vitest test suite, and drafting documentation. All verification logic, benchmark test cases, and production builds were executed and verified locally.
