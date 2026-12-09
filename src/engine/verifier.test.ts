import { describe, it, expect } from 'vitest';
import { parseUnifiedDiff } from './diffParser';
import { verifyWithHeuristic } from './heuristicVerifier';
import { normalizeVerificationReport } from './llmVerifier';
import { DEMO_PRESETS } from './presets';
import { runBenchmarkSuite } from './benchmarks';

describe('parseUnifiedDiff', () => {
  it('parses file paths, added/removed lines, and hunk line numbers', () => {
    const diff = `diff --git a/src/app.ts b/src/app.ts
--- a/src/app.ts
+++ b/src/app.ts
@@ -10,3 +10,4 @@
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;`;

    const parsed = parseUnifiedDiff(diff);
    expect(parsed.isUnifiedDiff).toBe(true);
    expect(parsed.files).toEqual(['src/app.ts']);
    expect(parsed.totalAdded).toBe(2);
    expect(parsed.totalRemoved).toBe(1);
    expect(parsed.addedLines[0].lineNumber).toBe(11);
    expect(parsed.addedLines[1].content).toBe('const c = 4;');
  });

  it('gracefully handles raw code snippets without unified diff markers', () => {
    const parsed = parseUnifiedDiff('const x = 42;\nreturn x;');
    expect(parsed.isUnifiedDiff).toBe(false);
    expect(parsed.totalAdded).toBe(2);
    expect(parsed.files).toEqual(['snippet.ts']);
  });
});

describe('verifyWithHeuristic across presets', () => {
  it('flags Auth Token Refresh PR for jwt.decode bypass and fallback secret', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === 'auth-jwt-regression')!;
    const report = verifyWithHeuristic(preset.input);

    expect(report.verdict).toBe('FLAGGED');
    expect(report.dimensions).toHaveLength(4);
    expect(report.findings.some((f) => f.title.includes('jwt.decode'))).toBe(true);
    expect(report.findings.some((f) => f.title.includes('Hardcoded secret'))).toBe(true);
    expect(report.reasoningTrace.length).toBeGreaterThanOrEqual(5);
  });

  it('flags SQL Search Filter Refactor for SQL injection and claim contradiction', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === 'sql-search-filter')!;
    const report = verifyWithHeuristic(preset.input);

    expect(report.verdict).toBe('FLAGGED');
    expect(report.findings.some((f) => f.dimension === 'security' && f.severity === 'critical')).toBe(true);
    expect(report.findings.some((f) => f.dimension === 'specAlignment')).toBe(true);
  });

  it('verifies clean Idempotent Billing Retry PR', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === 'idempotent-billing-retry')!;
    const report = verifyWithHeuristic(preset.input);

    expect(report.verdict).toBe('VERIFIED');
    expect(report.overallScore).toBeGreaterThanOrEqual(85);
    expect(report.calibration.calibratedConfidence).toBeGreaterThanOrEqual(70);
  });

  it('detects unawaited forEach(async) in Async Cache Invalidation preset', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === 'async-cache-invalidation')!;
    const report = verifyWithHeuristic(preset.input);

    expect(['NEEDS_REVIEW', 'FLAGGED']).toContain(report.verdict);
    expect(report.findings.some((f) => f.title.includes('forEach'))).toBe(true);
  });
});

describe('normalizeVerificationReport (Live LLM schema guard)', () => {
  it('normalizes fenced JSON and fills missing dimensions safely', () => {
    const raw = `\`\`\`json
    {
      "verdict": "FLAGGED",
      "overallScore": 42,
      "executiveSummary": "Critical SQLi found.",
      "dimensions": [
        { "id": "security", "score": 15, "confidence": 92, "status": "fail", "summary": "SQL injection detected." }
      ],
      "findings": [
        { "dimension": "security", "severity": "critical", "title": "SQLi", "detail": "Interpolated query", "recommendation": "Bind params" }
      ]
    }
    \`\`\``;

    const report = normalizeVerificationReport(raw, {
      mode: 'openai-compatible',
      modelName: 'gpt-4o-mini',
      latencyMs: 620,
    });

    expect(report.verdict).toBe('FLAGGED');
    expect(report.overallScore).toBe(42);
    expect(report.dimensions).toHaveLength(4);
    expect(report.dimensions.find((d) => d.id === 'security')?.score).toBe(15);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0].id).toBe('F-01');
  });
});

describe('Benchmark Suite (Detection Passes & Documented Intentional Failures)', () => {
  it('passes TC-01 & TC-02 detections and transparently reproduces TC-03 & TC-04 known limitations', () => {
    const results = runBenchmarkSuite();
    expect(results).toHaveLength(4);

    const tc01 = results.find((r) => r.testCase.id === 'TC-01')!;
    const tc02 = results.find((r) => r.testCase.id === 'TC-02')!;
    const tc03 = results.find((r) => r.testCase.id === 'TC-03')!;
    const tc04 = results.find((r) => r.testCase.id === 'TC-04')!;

    expect(tc01.status).toBe('PASS');
    expect(tc02.status).toBe('PASS');
    expect(tc03.status).toBe('KNOWN_FAILURE');
    expect(tc03.report.limitationsTriggered.length).toBeGreaterThan(0);
    expect(tc04.status).toBe('KNOWN_FAILURE');
    expect(tc04.report.limitationsTriggered.some((l) => l.includes('stripe.paymentIntents.autoReconcileStrict'))).toBe(
      true
    );
  });
});
