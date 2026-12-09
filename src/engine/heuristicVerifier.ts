import { parseUnifiedDiff, type DiffLine } from './diffParser';
import type {
  DimensionResult,
  DimensionStatus,
  Finding,
  TraceStep,
  Verdict,
  VerificationInput,
  VerificationReport,
} from './types';

function clamp(val: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function statusFromScore(score: number): DimensionStatus {
  if (score >= 80) return 'pass';
  if (score >= 55) return 'warn';
  return 'fail';
}

function formatRef(line: DiffLine): string {
  return `${line.filePath}:L${line.lineNumber}`;
}

export function verifyWithHeuristic(input: VerificationInput): VerificationReport {
  const start = performance.now();
  const parsed = parseUnifiedDiff(input.diff || '');
  const claim = (input.claim || '').trim();
  const addedText = parsed.addedLines.map((l) => l.content).join('\n');
  const fullCodeText = [...parsed.contextLines, ...parsed.addedLines].map((l) => l.content).join('\n');

  const findings: Finding[] = [];
  const trace: TraceStep[] = [];
  const uncertaintyFactors: string[] = [];
  const limitationsTriggered: string[] = [];

  let findingCounter = 1;
  const addFinding = (f: Omit<Finding, 'id'>) => {
    findings.push({ id: `F-${String(findingCounter++).padStart(2, '0')}`, ...f });
  };

  // Step 1: Parse Diff
  trace.push({
    step: 1,
    phase: 'PARSE',
    action: 'Parse unified diff structure & line metadata',
    observation: parsed.isUnifiedDiff
      ? `Parsed ${parsed.files.length} file(s): ${parsed.files.join(', ')} (+${parsed.totalAdded} / -${parsed.totalRemoved} lines, ${parsed.contextLines.length} context lines).`
      : `Input detected as raw code snippet (${parsed.totalAdded} non-empty lines). Treating all lines as proposed additions.`,
    durationMs: 2,
  });

  // Step 2: Claim Decomposition
  const claimSignals: string[] = [];
  if (/\b(parameteriz|prepared|sql\s*injection|sqli|sanitiz)/i.test(claim)) claimSignals.push('parameterized-sql');
  if (/\b(signature|jwt|verify|auth|token)/i.test(claim)) claimSignals.push('auth-verification');
  if (/\b(rate\s*limit|throttl|quota)/i.test(claim)) claimSignals.push('rate-limiting');
  if (/\b(unit\s*test|tests?|test\s*coverage|spec)/i.test(claim)) claimSignals.push('unit-tests');
  if (/\b(idempoten|dedup|retry)/i.test(claim)) claimSignals.push('idempotency');
  if (/\b(cache|invalidat|evict)/i.test(claim)) claimSignals.push('cache-invalidation');
  if (/\b(atomic|race|lock|thread[\s-]*safe|concurren)/i.test(claim)) claimSignals.push('concurrency-safety');
  if (/\b(native|sdk|api|stripe|webhook)/i.test(claim)) claimSignals.push('external-api-claim');

  trace.push({
    step: 2,
    phase: 'CLAIM_DECOMPOSE',
    action: 'Extract verifiable requirement clauses from PR claim',
    observation:
      claimSignals.length > 0
        ? `Identified ${claimSignals.length} verifiable claim intent(s): ${claimSignals.join(', ')}.`
        : claim.length > 0
          ? 'Claim contains general prose without explicit technical contract keywords; evaluating against code hygiene and diff substance.'
          : 'No explicit PR claim supplied; Spec Alignment will be scored with reduced evidence confidence.',
    durationMs: 2,
  });

  // ---------------------------------------------------------------------------
  // Dimension 1: Logic & Correctness
  // ---------------------------------------------------------------------------
  let logicScore = 94;

  for (const line of parsed.addedLines) {
    const c = line.content;

    if (/\.forEach\s*\(\s*async\b/.test(c)) {
      logicScore -= 30;
      addFinding({
        dimension: 'logic',
        severity: 'high',
        title: 'Unawaited async callback inside Array.prototype.forEach',
        detail:
          '`forEach(async ...)` does not await returned promises, causing fire-and-forget execution and premature function completion.',
        lineRef: formatRef(line),
        recommendation: 'Replace with `for (const item of list) { await ... }` or `await Promise.all(list.map(async ...))`.',
      });
    }

    if (/catch\s*(\([^)]*\))?\s*\{\s*(\/\/[^\n]*)?\s*\}/.test(c)) {
      logicScore -= 20;
      addFinding({
        dimension: 'logic',
        severity: 'medium',
        title: 'Empty catch block swallows runtime errors',
        detail: 'Silently ignoring exceptions hides failures and can leave application state inconsistent.',
        lineRef: formatRef(line),
        recommendation: 'Log the error with context, rethrow, or return a typed failure result.',
      });
    }

    if (/[^=!<>]==[^=]/.test(c) && !/==\s*null/.test(c)) {
      logicScore -= 8;
      addFinding({
        dimension: 'logic',
        severity: 'low',
        title: 'Loose equality (==) detected',
        detail: 'Loose equality performs implicit type coercion which can introduce subtle truthiness bugs.',
        lineRef: formatRef(line),
        recommendation: 'Use strict equality (`===` / `!==`).',
      });
    }

    if (/\bif\s*\(\s*[a-zA-Z_$][\w$]*\s*=\s*[^=]/.test(c)) {
      logicScore -= 25;
      addFinding({
        dimension: 'logic',
        severity: 'high',
        title: 'Assignment inside conditional expression',
        detail: 'Single `=` inside an `if (...)` condition is likely a typo for `===`.',
        lineRef: formatRef(line),
        recommendation: 'Use `===` for comparison or move the assignment outside the condition.',
      });
    }
  }

  // Check multi-line empty catch across addedText
  if (/catch\s*(\([^)]*\))?\s*\{\s*\n\s*(\/\/[^\n]*\n\s*)?\}/.test(addedText)) {
    logicScore -= 18;
    addFinding({
      dimension: 'logic',
      severity: 'medium',
      title: 'Swallowed exception in multi-line catch block',
      detail: 'The catch block contains no error handling, logging, or fallback behavior.',
      recommendation: 'Handle the failure explicitly or propagate it to the caller.',
    });
  }

  // Check for async state read-modify-write across await (surface limitation note)
  const hasAsyncAwait = /\basync\b/.test(fullCodeText) && /\bawait\b/.test(fullCodeText);
  if (hasAsyncAwait && !/\b(lock|mutex|transaction|FOR UPDATE|CAS|compareAndSwap)\b/i.test(fullCodeText)) {
    limitationsTriggered.push(
      'Cross-request async interleaving (TOCTOU race conditions) cannot be formally proven by static heuristic rules alone.'
    );
  }

  logicScore = clamp(logicScore);

  // ---------------------------------------------------------------------------
  // Dimension 2: Security & Edge Cases
  // ---------------------------------------------------------------------------
  let securityScore = 96;

  for (const line of parsed.addedLines) {
    const c = line.content;

    // SQL injection via template literal or string concatenation
    if (
      /(\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b).*\$\{[^}]+\}/i.test(c) ||
      /(\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b).*['"`]\s*\+\s*[a-zA-Z_$]/i.test(c)
    ) {
      securityScore -= 48;
      addFinding({
        dimension: 'security',
        severity: 'critical',
        title: 'Potential SQL Injection via dynamic query interpolation',
        detail:
          'User-controlled or dynamic expressions are interpolated directly into a SQL query string instead of using bound parameters.',
        lineRef: formatRef(line),
        recommendation: 'Use parameterized queries (`$1`, `?`, or ORM query builders) and never interpolate variables into SQL strings.',
      });
    }

    // jwt.decode instead of jwt.verify
    if (/jwt\.decode\s*\(/.test(c) && !/jwt\.verify\s*\(/.test(addedText)) {
      securityScore -= 45;
      addFinding({
        dimension: 'security',
        severity: 'critical',
        title: 'Unverified JWT decoding (`jwt.decode` without `jwt.verify`)',
        detail:
          '`jwt.decode()` only base64-decodes the payload without verifying the cryptographic signature or expiration claims, allowing token forgery.',
        lineRef: formatRef(line),
        recommendation: 'Use `jwt.verify(token, secret, { algorithms: [...] })` and reject invalid or expired tokens.',
      });
    }

    // Hardcoded fallback secret or credential
    if (
      /(\|\||\?\?)\s*['"`][^'"`]*(secret|key|pass|token|dev)[^'"`]*['"`]/i.test(c) ||
      /\b(api[_-]?key|secret|password|jwt[_-]?secret)\s*[:=]\s*['"`][A-Za-z0-9_\-!@#$%^&*]{6,}['"`]/i.test(c)
    ) {
      securityScore -= 32;
      addFinding({
        dimension: 'security',
        severity: 'high',
        title: 'Hardcoded secret or insecure fallback credential',
        detail:
          'Embedding static secrets or fallback signing keys in source code compromises production security if environment variables are unset.',
        lineRef: formatRef(line),
        recommendation: 'Fail fast at startup when required secret environment variables are missing.',
      });
    }

    // eval / Function / XSS
    if (/\b(eval\s*\(|new\s+Function\s*\(|dangerouslySetInnerHTML|innerHTML\s*=)/.test(c)) {
      securityScore -= 38;
      addFinding({
        dimension: 'security',
        severity: 'high',
        title: 'Unsafe dynamic code execution or raw HTML injection sink',
        detail: 'Detected `eval`, `new Function`, or raw HTML DOM sink which can enable XSS or arbitrary code execution.',
        lineRef: formatRef(line),
        recommendation: 'Avoid dynamic code evaluation; sanitize HTML or render via safe framework bindings.',
      });
    }

    // Disabled TLS
    if (/rejectUnauthorized\s*:\s*false/.test(c)) {
      securityScore -= 35;
      addFinding({
        dimension: 'security',
        severity: 'high',
        title: 'TLS certificate validation disabled',
        detail: '`rejectUnauthorized: false` exposes outbound connections to man-in-the-middle attacks.',
        lineRef: formatRef(line),
        recommendation: 'Remove `rejectUnauthorized: false` and configure trusted CA certificates properly.',
      });
    }
  }

  securityScore = clamp(securityScore);

  trace.push({
    step: 3,
    phase: 'ANALYZE',
    action: 'Scan added diff hunks for logic hazards and security vulnerabilities',
    observation: `Logic score: ${logicScore}/100, Security score: ${securityScore}/100 across ${parsed.totalAdded} added line(s). Found ${findings.length} static issue(s).`,
    durationMs: 4,
  });

  // ---------------------------------------------------------------------------
  // Dimension 3: Spec Alignment
  // ---------------------------------------------------------------------------
  let specScore = claim.length > 0 ? 92 : 65;

  const substantiveAddedLines = parsed.addedLines.filter((l) => {
    const t = l.content.trim();
    return (
      t.length > 0 &&
      !t.startsWith('//') &&
      !t.startsWith('/*') &&
      !t.startsWith('*') &&
      !t.startsWith('console.log')
    );
  });

  if (claim.length > 20 && substantiveAddedLines.length === 0) {
    specScore -= 55;
    addFinding({
      dimension: 'specAlignment',
      severity: 'high',
      title: 'Substantive PR claim backed only by comments or logging',
      detail:
        'The PR claim describes functional behavior changes, but the diff contains no substantive executable code additions.',
      recommendation: 'Verify that the intended implementation files were committed in this PR.',
    });
  }

  if (claimSignals.includes('parameterized-sql')) {
    const hasSqlInjection = findings.some((f) => f.title.includes('SQL Injection'));
    const hasParamPlaceholders = /(\$\d+|\?|\bbind\b|\bparams\b|sql`)/i.test(addedText);
    if (hasSqlInjection) {
      specScore -= 50;
      addFinding({
        dimension: 'specAlignment',
        severity: 'critical',
        title: 'Claim contradicts diff: "parameterized query" claim vs. interpolated SQL',
        detail:
          'The PR claims to use parameterized SQL filters, but the diff interpolates variables directly into the query string.',
        recommendation: 'Replace string interpolation with bound query parameters to match the stated specification.',
      });
    } else if (!hasParamPlaceholders) {
      specScore -= 20;
      addFinding({
        dimension: 'specAlignment',
        severity: 'medium',
        title: 'Parameterized query claim lacks visible parameter bindings in diff',
        detail: 'Claim mentions parameterized queries, but no `$1`/`?`/parameter array was detected in the added lines.',
        recommendation: 'Include the parameterized query call site in the diff or link the query builder helper.',
      });
    }
  }

  if (claimSignals.includes('auth-verification')) {
    if (/jwt\.decode\s*\(/.test(addedText) && !/jwt\.verify\s*\(/.test(addedText)) {
      specScore -= 48;
      addFinding({
        dimension: 'specAlignment',
        severity: 'critical',
        title: 'Claim contradicts diff: signature verification claimed but only `jwt.decode` used',
        detail:
          'The PR claims strict signature verification, yet the diff replaces or implements auth using `jwt.decode` without verifying signatures.',
        recommendation: 'Switch to `jwt.verify` with explicit algorithm and issuer/audience checks.',
      });
    }
  }

  if (claimSignals.includes('rate-limiting')) {
    const hasRateLimitImpl = /\b(rateLimit|limiter|bucket|windowMs|429|TooManyRequests|retryAfter|maxRequests)\b/i.test(
      addedText
    );
    if (!hasRateLimitImpl) {
      specScore -= 42;
      addFinding({
        dimension: 'specAlignment',
        severity: 'high',
        title: 'Missing rate limiting implementation claimed in PR description',
        detail:
          'The PR claim specifies rate limiting, but no limiter middleware, counter, or HTTP 429 guard appears in the diff.',
        recommendation: 'Implement the rate limiter or update the PR description to accurately reflect scope.',
      });
    }
  }

  if (claimSignals.includes('unit-tests')) {
    const hasTests =
      parsed.files.some((f) => /\.(test|spec)\.[jt]sx?$/i.test(f)) ||
      /\b(describe|it|test|expect|assert)\s*\(/.test(addedText);
    if (!hasTests) {
      specScore -= 30;
      addFinding({
        dimension: 'specAlignment',
        severity: 'medium',
        title: 'Unit tests claimed in PR summary but absent from diff',
        detail: 'No test files or assertion blocks (`describe`/`it`/`expect`) were found in the submitted diff.',
        recommendation: 'Add automated tests covering the changed code paths before merging.',
      });
    }
  }

  if (claimSignals.includes('idempotency')) {
    const hasIdempotency = /\b(idempotency|idempotent|dedupe|on\s+conflict|upsert|unique)\b/i.test(addedText);
    if (!hasIdempotency) {
      specScore -= 32;
      addFinding({
        dimension: 'specAlignment',
        severity: 'medium',
        title: 'Idempotency claim not evidenced in diff',
        detail: 'Claim references idempotent execution, but no idempotency key or conflict guard is visible in added lines.',
        recommendation: 'Add an idempotency key check or database unique constraint guard.',
      });
    }
  }

  if (claimSignals.includes('cache-invalidation')) {
    const hasInvalidation = /\.(delete|clear|del|invalidate|evict)\s*\(/i.test(addedText);
    if (!hasInvalidation) {
      specScore -= 25;
      addFinding({
        dimension: 'specAlignment',
        severity: 'medium',
        title: 'Cache invalidation claim lacks explicit eviction call',
        detail: 'Expected a cache `.delete()`, `.del()`, or `.clear()` call matching the claim.',
        recommendation: 'Ensure the target cache key is invalidated on write paths.',
      });
    }
  }

  specScore = clamp(specScore);

  trace.push({
    step: 4,
    phase: 'CROSS_CHECK',
    action: 'Cross-check PR claim clauses against diff evidence',
    observation: `Spec Alignment score: ${specScore}/100. Checked ${claimSignals.length} claim intent(s) against ${substantiveAddedLines.length} substantive code line(s).`,
    durationMs: 3,
  });

  // ---------------------------------------------------------------------------
  // Dimension 4: Evidence Confidence & Calibration
  // ---------------------------------------------------------------------------
  let evidenceScore = 88;
  let evidenceCoverage = 84;

  if (!parsed.isUnifiedDiff) {
    evidenceScore -= 12;
    evidenceCoverage -= 15;
    uncertaintyFactors.push('Input is a raw snippet rather than a unified git diff (missing file paths & surrounding hunk context).');
  }

  if (parsed.contextLines.length < 3 && parsed.isUnifiedDiff) {
    evidenceScore -= 8;
    evidenceCoverage -= 10;
    uncertaintyFactors.push('Minimal surrounding context lines in diff hunks; caller invariants are unseen.');
  }

  if (!claim) {
    evidenceScore -= 18;
    evidenceCoverage -= 20;
    uncertaintyFactors.push('No PR claim or specification provided to anchor Spec Alignment.');
  }

  // External SDK / third-party API symbol calls that cannot be verified offline
  const externalSdkMatch = fullCodeText.match(
    /\b(stripe|octokit|aws|s3|prisma|supabase|firebase|twilio|sendgrid)\.[a-zA-Z0-9_.]+\s*\(/gi
  );
  if (externalSdkMatch && externalSdkMatch.length > 0) {
    evidenceScore -= 22;
    evidenceCoverage -= 18;
    const uniqueCalls = Array.from(new Set(externalSdkMatch.map((m) => m.replace(/\($/, '')))).slice(0, 3);
    uncertaintyFactors.push(
      `External SDK method(s) (${uniqueCalls.join(', ')}) cannot be verified against live package type definitions in offline heuristic mode.`
    );
    limitationsTriggered.push(
      `Unverified external SDK symbol(s): ${uniqueCalls.join(', ')} — heuristic mode cannot detect hallucinated third-party API method names without TypeScript compiler / SDK docs grounding.`
    );
    addFinding({
      dimension: 'evidenceConfidence',
      severity: 'info',
      title: 'External SDK symbols unverified offline',
      detail: `Detected calls to ${uniqueCalls.join(', ')}. Heuristic mode does not resolve node_modules type definitions to confirm method existence.`,
      recommendation: 'Run `tsc --noEmit` in CI or use Live LLM Mode with SDK documentation context.',
    });
  }

  if (input.context && input.context.trim().length > 20) {
    evidenceScore += 6;
    evidenceCoverage += 10;
  }

  evidenceScore = clamp(evidenceScore);
  evidenceCoverage = clamp(evidenceCoverage);

  // Compute overall score (weighted: Security 30%, Logic 28%, Spec 27%, Evidence 15%)
  const overallScore = clamp(
    securityScore * 0.3 + logicScore * 0.28 + specScore * 0.27 + evidenceScore * 0.15
  );

  const hasCritical = findings.some((f) => f.severity === 'critical');
  const hasHigh = findings.some((f) => f.severity === 'high');

  let verdict: Verdict;
  if (hasCritical || overallScore < 55 || securityScore < 40 || logicScore < 40 || specScore < 35) {
    verdict = 'FLAGGED';
  } else if (hasHigh || overallScore < 78) {
    verdict = 'NEEDS_REVIEW';
  } else if (evidenceScore < 55) {
    verdict = 'INSUFFICIENT_EVIDENCE';
  } else {
    verdict = 'VERIFIED';
  }

  const rawConfidence = clamp(86 - findings.filter((f) => f.severity === 'info').length * 4);
  const calibratedConfidence = clamp(
    rawConfidence - uncertaintyFactors.length * 10 - (limitationsTriggered.length > 0 ? 6 : 0),
    32,
    95
  );

  trace.push({
    step: 5,
    phase: 'CALIBRATE',
    action: 'Calibrate final verdict and uncertainty bounds',
    observation: `Verdict: ${verdict} (${overallScore}/100). Calibrated confidence: ${calibratedConfidence}% (raw ${rawConfidence}%, ${uncertaintyFactors.length} uncertainty factor(s)).`,
    durationMs: 2,
  });

  const dimensions: DimensionResult[] = [
    {
      id: 'logic',
      label: 'Logic & Correctness',
      score: logicScore,
      confidence: clamp(calibratedConfidence + 4, 35, 96),
      status: statusFromScore(logicScore),
      summary:
        logicScore >= 80
          ? 'No obvious control-flow or async anti-patterns detected in added hunks.'
          : 'Detected logic or async execution hazards that may cause runtime defects.',
    },
    {
      id: 'security',
      label: 'Security & Edge Cases',
      score: securityScore,
      confidence: clamp(calibratedConfidence + 6, 40, 97),
      status: statusFromScore(securityScore),
      summary:
        securityScore >= 80
          ? 'No high-risk injection, auth bypass, or hardcoded secret patterns detected.'
          : 'Detected high-severity security weaknesses requiring remediation before merge.',
    },
    {
      id: 'specAlignment',
      label: 'Spec Alignment',
      score: specScore,
      confidence: clamp(calibratedConfidence - 2, 30, 94),
      status: statusFromScore(specScore),
      summary:
        specScore >= 80
          ? 'Diff additions align with the stated PR claim and expected artifacts.'
          : 'Discrepancy detected between the PR claim and the actual code changes.',
    },
    {
      id: 'evidenceConfidence',
      label: 'Evidence Confidence',
      score: evidenceScore,
      confidence: calibratedConfidence,
      status: statusFromScore(evidenceScore),
      summary:
        uncertaintyFactors.length === 0
          ? 'Sufficient diff structure and context available for deterministic verification.'
          : `${uncertaintyFactors.length} context gap(s) limit certainty; see calibration notes.`,
    },
  ];

  const executiveSummary =
    verdict === 'VERIFIED'
      ? `Diff passed all 4 verification dimensions (${overallScore}/100) with ${calibratedConfidence}% calibrated confidence.`
      : verdict === 'FLAGGED'
        ? `Flagged critical/blocking issues (${findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length} high/critical finding(s)). Do not merge without fixes.`
        : verdict === 'NEEDS_REVIEW'
          ? `Found moderate issues or claim-to-diff gaps (${overallScore}/100). Human review recommended before merge.`
          : `Insufficient diff or specification context to verify claims reliably (${evidenceScore}/100 evidence).`;

  const latencyMs = Math.max(1, Math.round(performance.now() - start));

  return {
    verdict,
    overallScore,
    mode: 'heuristic',
    modelName: 'diffsense-heuristic-v1 (deterministic)',
    timestamp: new Date().toISOString(),
    latencyMs,
    executiveSummary,
    dimensions,
    findings,
    reasoningTrace: trace,
    calibration: {
      rawConfidence,
      calibratedConfidence,
      evidenceCoverage,
      uncertaintyFactors,
    },
    limitationsTriggered,
  };
}
