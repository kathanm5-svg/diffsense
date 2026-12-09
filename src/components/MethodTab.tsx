export function MethodTab() {
  return (
    <div className="method-grid">
      <div className="method-card">
        <h3>1. Problem &amp; Core Idea</h3>
        <p>
          Code review fatigue and AI-generated PR summaries frequently cause <strong>claim-to-diff drift</strong>: a PR
          description promises &ldquo;parameterized SQL queries&rdquo; or &ldquo;strict JWT verification,&rdquo; while
          the actual diff introduces an injection sink, drops signature verification, or skips tests.
        </p>
        <p>
          <strong>DiffSense</strong> evaluates both the <em>stated technical claim</em> and the <em>code diff</em>{' '}
          together across 4 structured dimensions, emitting calibrated confidence scores and an auditable reasoning
          trace.
        </p>
      </div>

      <div className="method-card">
        <h3>2. AI Model &amp; Dual-Mode Method</h3>
        <ul>
          <li>
            <strong>Live LLM Mode (BYOK):</strong> Calls any OpenAI-compatible endpoint (OpenAI, OpenRouter, Groq,
            Ollama) or Google Gemini API directly from the browser using strict JSON schema prompting (
            <code>response_format: json_object</code> / <code>responseMimeType: application/json</code>) and a defensive
            TypeScript schema normalizer.
          </li>
          <li>
            <strong>Built-in Deterministic Heuristic + Trace Mode:</strong> Runs locally with zero API key using a
            unified diff parser, claim-clause decomposer, static hazard scanner, and uncertainty calibrator so judges
            can test every workflow immediately.
          </li>
        </ul>
      </div>

      <div className="method-card">
        <h3>3. Four Structured Dimensions</h3>
        <ul>
          <li>
            <strong>Logic &amp; Correctness:</strong> Async execution hazards (<code>forEach(async)</code>), swallowed
            exceptions, conditional assignments, and control-flow defects.
          </li>
          <li>
            <strong>Security &amp; Edge Cases:</strong> SQL interpolation, unverified <code>jwt.decode()</code>,
            hardcoded fallback secrets, XSS/eval sinks, disabled TLS.
          </li>
          <li>
            <strong>Spec Alignment:</strong> Cross-checks PR claim clauses (parameterized SQL, auth verification, rate
            limiting, idempotency, unit tests) against actual diff additions.
          </li>
          <li>
            <strong>Evidence Confidence:</strong> Penalizes missing hunk context, raw snippets, and unverified external
            SDK calls, calibrating raw confidence into bounded confidence.
          </li>
        </ul>
      </div>

      <div className="method-card">
        <h3>4. Known Limitations &amp; Testing</h3>
        <ul>
          <li>
            <strong>TOCTOU Async Race Conditions (TC-03):</strong> Static heuristics cannot model concurrent request
            interleaving across <code>await</code> boundaries; requires Live LLM reasoning or formal/DB locking.
          </li>
          <li>
            <strong>Hallucinated Third-Party APIs (TC-04):</strong> Without live <code>node_modules</code> type
            definitions, offline verifiers cannot confirm if a method like{' '}
            <code>stripe.paymentIntents.autoReconcileStrict()</code> exists.
          </li>
          <li>
            <strong>Automated Verification:</strong> Verified via Vitest unit tests (<code>npm test</code>) covering
            diff parsing, all 4 demo presets, LLM JSON normalization, and the 4-case benchmark suite.
          </li>
        </ul>
      </div>
    </div>
  );
}
