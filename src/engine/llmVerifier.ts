import type {
  DimensionId,
  DimensionResult,
  Finding,
  LiveLlmConfig,
  Severity,
  TraceStep,
  Verdict,
  VerificationInput,
  VerificationMode,
  VerificationReport,
} from './types';

const VALID_VERDICTS: Verdict[] = ['VERIFIED', 'NEEDS_REVIEW', 'FLAGGED', 'INSUFFICIENT_EVIDENCE'];
const VALID_SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const VALID_DIMENSIONS: DimensionId[] = ['logic', 'security', 'specAlignment', 'evidenceConfidence'];

const DIMENSION_LABELS: Record<DimensionId, string> = {
  logic: 'Logic & Correctness',
  security: 'Security & Edge Cases',
  specAlignment: 'Spec Alignment',
  evidenceConfidence: 'Evidence Confidence',
};

export function buildVerificationPrompt(input: VerificationInput): { system: string; user: string } {
  const system = `You are DiffSense, an AI Claim & Code-Diff Verifier.
Evaluate the user's PR diff and technical claim across 4 exact dimensions:
1. "logic" (Logic & Correctness)
2. "security" (Security & Edge Cases)
3. "specAlignment" (Spec Alignment — does the diff actually satisfy the claim?)
4. "evidenceConfidence" (Evidence Confidence — how much direct evidence exists vs. missing context or unverified external APIs?)

Respond ONLY with a single valid JSON object matching this exact schema:
{
  "verdict": "VERIFIED" | "NEEDS_REVIEW" | "FLAGGED" | "INSUFFICIENT_EVIDENCE",
  "overallScore": 0-100,
  "executiveSummary": "1-2 sentence summary",
  "dimensions": [
    {
      "id": "logic" | "security" | "specAlignment" | "evidenceConfidence",
      "label": "string",
      "score": 0-100,
      "confidence": 0-100,
      "status": "pass" | "warn" | "fail",
      "summary": "string"
    }
  ],
  "findings": [
    {
      "id": "F-01",
      "dimension": "logic" | "security" | "specAlignment" | "evidenceConfidence",
      "severity": "critical" | "high" | "medium" | "low" | "info",
      "title": "string",
      "detail": "string",
      "lineRef": "optional file:line",
      "recommendation": "string"
    }
  ],
  "reasoningTrace": [
    {
      "step": 1,
      "phase": "PARSE" | "CLAIM_DECOMPOSE" | "ANALYZE" | "CROSS_CHECK" | "CALIBRATE",
      "action": "string",
      "observation": "string",
      "durationMs": 10
    }
  ],
  "calibration": {
    "rawConfidence": 0-100,
    "calibratedConfidence": 0-100,
    "evidenceCoverage": 0-100,
    "uncertaintyFactors": ["string"]
  },
  "limitationsTriggered": ["string"]
}`;

  const user = `PR / Claim Title: ${input.title || 'Untitled Diff'}

Stated Claim / Spec:
${input.claim || '(None provided)'}

${input.context ? `Additional Context:\n${input.context}\n` : ''}
Code Diff / Snippet:
\`\`\`diff
${input.diff}
\`\`\``;

  return { system, user };
}

function clamp(n: unknown, fallback = 50): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Model response did not contain a valid JSON object.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
}

/**
 * Validates and normalizes an untrusted JSON payload from a Live LLM into a guaranteed VerificationReport.
 */
export function normalizeVerificationReport(
  rawText: string,
  meta: { mode: VerificationMode; modelName: string; latencyMs: number }
): VerificationReport {
  const parsed = extractJsonObject(rawText);

  const verdict: Verdict = VALID_VERDICTS.includes(parsed.verdict as Verdict)
    ? (parsed.verdict as Verdict)
    : 'NEEDS_REVIEW';

  const rawDims = Array.isArray(parsed.dimensions) ? parsed.dimensions : [];
  const dimensions: DimensionResult[] = VALID_DIMENSIONS.map((dimId) => {
    const found = rawDims.find(
      (d): d is Record<string, unknown> => typeof d === 'object' && d !== null && (d as Record<string, unknown>).id === dimId
    );
    const score = clamp(found?.score, 60);
    const confidence = clamp(found?.confidence, 70);
    const status =
      found?.status === 'pass' || found?.status === 'warn' || found?.status === 'fail'
        ? found.status
        : score >= 80
          ? 'pass'
          : score >= 55
            ? 'warn'
            : 'fail';
    return {
      id: dimId,
      label: typeof found?.label === 'string' && found.label.trim() ? found.label : DIMENSION_LABELS[dimId],
      score,
      confidence,
      status,
      summary:
        typeof found?.summary === 'string' && found.summary.trim()
          ? found.summary
          : 'Evaluated by live LLM verifier.',
    };
  });

  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
  const findings: Finding[] = rawFindings
    .filter((f): f is Record<string, unknown> => typeof f === 'object' && f !== null)
    .map((f, idx) => ({
      id: typeof f.id === 'string' && f.id.trim() ? f.id : `F-${String(idx + 1).padStart(2, '0')}`,
      dimension: VALID_DIMENSIONS.includes(f.dimension as DimensionId) ? (f.dimension as DimensionId) : 'logic',
      severity: VALID_SEVERITIES.includes(f.severity as Severity) ? (f.severity as Severity) : 'medium',
      title: typeof f.title === 'string' && f.title.trim() ? f.title : 'Untitled Finding',
      detail: typeof f.detail === 'string' ? f.detail : '',
      lineRef: typeof f.lineRef === 'string' && f.lineRef.trim() ? f.lineRef : undefined,
      recommendation: typeof f.recommendation === 'string' ? f.recommendation : 'Review and address this finding.',
    }));

  const rawTrace = Array.isArray(parsed.reasoningTrace) ? parsed.reasoningTrace : [];
  const validPhases: TraceStep['phase'][] = ['PARSE', 'CLAIM_DECOMPOSE', 'ANALYZE', 'CROSS_CHECK', 'CALIBRATE'];
  const reasoningTrace: TraceStep[] =
    rawTrace.length > 0
      ? rawTrace
          .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null)
          .map((t, idx) => ({
            step: typeof t.step === 'number' ? t.step : idx + 1,
            phase: validPhases.includes(t.phase as TraceStep['phase'])
              ? (t.phase as TraceStep['phase'])
              : validPhases[Math.min(idx, validPhases.length - 1)],
            action: typeof t.action === 'string' ? t.action : `Step ${idx + 1}`,
            observation: typeof t.observation === 'string' ? t.observation : '',
            durationMs: typeof t.durationMs === 'number' ? Math.max(1, Math.round(t.durationMs)) : 12,
          }))
      : [
          {
            step: 1,
            phase: 'ANALYZE',
            action: `Live LLM verification (${meta.modelName})`,
            observation: `Completed structured evaluation in ${meta.latencyMs}ms.`,
            durationMs: meta.latencyMs,
          },
        ];

  const rawCal =
    typeof parsed.calibration === 'object' && parsed.calibration !== null
      ? (parsed.calibration as Record<string, unknown>)
      : {};

  const calibration = {
    rawConfidence: clamp(rawCal.rawConfidence, 78),
    calibratedConfidence: clamp(rawCal.calibratedConfidence, 72),
    evidenceCoverage: clamp(rawCal.evidenceCoverage, 75),
    uncertaintyFactors: Array.isArray(rawCal.uncertaintyFactors)
      ? rawCal.uncertaintyFactors.filter((u): u is string => typeof u === 'string')
      : [],
  };

  const limitationsTriggered = Array.isArray(parsed.limitationsTriggered)
    ? parsed.limitationsTriggered.filter((l): l is string => typeof l === 'string')
    : [];

  const avgScore = Math.round(dimensions.reduce((acc, d) => acc + d.score, 0) / dimensions.length);

  return {
    verdict,
    overallScore: clamp(parsed.overallScore, avgScore),
    mode: meta.mode,
    modelName: meta.modelName,
    timestamp: new Date().toISOString(),
    latencyMs: meta.latencyMs,
    executiveSummary:
      typeof parsed.executiveSummary === 'string' && parsed.executiveSummary.trim()
        ? parsed.executiveSummary
        : `Live LLM verdict: ${verdict} (${clamp(parsed.overallScore, avgScore)}/100).`,
    dimensions,
    findings,
    reasoningTrace,
    calibration,
    limitationsTriggered,
  };
}

export async function verifyWithLiveLlm(
  input: VerificationInput,
  config: LiveLlmConfig
): Promise<VerificationReport> {
  if (!config.apiKey.trim()) {
    throw new Error('API key is required for Live LLM Mode. Switch to Built-in Heuristic Mode to test without a key.');
  }

  const { system, user } = buildVerificationPrompt(input);
  const start = performance.now();

  if (config.provider === 'gemini') {
    const model = config.model.trim() || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 260)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return normalizeVerificationReport(rawText, { mode: 'gemini', modelName: model, latencyMs });
  }

  // OpenAI-compatible endpoint
  const baseUrl = (config.baseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = config.model.trim() || 'gpt-4o-mini';

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI-compatible API error (${res.status}): ${errText.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data.choices?.[0]?.message?.content ?? '';
  const latencyMs = Math.max(1, Math.round(performance.now() - start));
  return normalizeVerificationReport(rawText, {
    mode: 'openai-compatible',
    modelName: model,
    latencyMs,
  });
}
