import { useMemo, useState } from 'react';
import { runBenchmarkSuite } from '../engine/benchmarks';
import type { BenchmarkResult, VerificationInput } from '../engine/types';

interface BenchmarkTabProps {
  onLoadInVerifier: (input: VerificationInput) => void;
}

export function BenchmarkTab({ onLoadInVerifier }: BenchmarkTabProps) {
  const [results, setResults] = useState<BenchmarkResult[]>(() => runBenchmarkSuite());
  const [lastRunAt, setLastRunAt] = useState<string>(() => new Date().toLocaleTimeString());

  const stats = useMemo(() => {
    const passed = results.filter((r) => r.status === 'PASS').length;
    const knownFailures = results.filter((r) => r.status === 'KNOWN_FAILURE').length;
    const unexpected = results.filter((r) => r.status === 'UNEXPECTED_FAIL').length;
    return { total: results.length, passed, knownFailures, unexpected };
  }, [results]);

  const handleRerun = () => {
    setResults(runBenchmarkSuite());
    setLastRunAt(new Date().toLocaleTimeString());
  };

  return (
    <div>
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header" style={{ marginBottom: 8 }}>
          <div>
            <h2 className="panel-title">Failure Cases &amp; Benchmark Suite</h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              Transparent evaluation of DiffSense across 4 concrete test cases: 2 passing detections (SQLi &amp; Spec
              Drift) and 2 intentional failure cases (subtle cross-request TOCTOU race condition &amp; hallucinated
              third-party SDK API name).
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={handleRerun}>
            Re-run Benchmark Suite
          </button>
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
          Last executed against <code>diffsense-heuristic-v1</code> at {lastRunAt}. Automated CI counterpart:{' '}
          <code>npm test</code> (Vitest).
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <div className="kpi-val">{stats.total}</div>
          <div className="kpi-label">Total Benchmark Cases</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-val" style={{ color: 'var(--emerald)' }}>
            {stats.passed} / 2
          </div>
          <div className="kpi-label">Core Detections Passed</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-val" style={{ color: 'var(--amber)' }}>
            {stats.knownFailures} / 2
          </div>
          <div className="kpi-label">Intentional Failure Cases Documented</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-val" style={{ color: stats.unexpected === 0 ? 'var(--emerald)' : 'var(--rose)' }}>
            {stats.unexpected}
          </div>
          <div className="kpi-label">Unexpected Regressions</div>
        </div>
      </div>

      <div className="bench-grid">
        {results.map((res) => {
          const isFailure = res.status === 'KNOWN_FAILURE';
          return (
            <div key={res.testCase.id} className={`bench-card ${isFailure ? 'known-failure' : ''}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)' }}>
                    {res.testCase.id} • {res.testCase.category === 'DETECTION_PASS' ? 'Core Detection' : 'Intentional Failure Case'}
                  </span>
                  <h3 style={{ margin: '3px 0 0', fontSize: 15 }}>{res.testCase.name}</h3>
                </div>
                <span className={`status-pill ${res.status}`}>
                  {res.status === 'KNOWN_FAILURE' ? 'KNOWN LIMITATION' : res.status}
                </span>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                <strong>Claim:</strong> {res.testCase.input.claim}
              </div>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 10,
                  fontSize: 12,
                  background: 'var(--bg-input)',
                  padding: '8px 10px',
                  borderRadius: 7,
                  border: '1px solid var(--border)',
                }}
              >
                <span>
                  Ideal Verdict: <strong>{res.testCase.expectedIdealVerdict}</strong>
                </span>
                <span>•</span>
                <span>
                  Actual Heuristic Verdict: <strong>{res.report.verdict}</strong> ({res.report.overallScore}/100)
                </span>
                <span>•</span>
                <span>
                  Calibrated Conf: <strong>{res.report.calibration.calibratedConfidence}%</strong>
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {res.report.dimensions.map((d) => (
                  <div
                    key={d.id}
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '6px 8px',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>
                      {d.id === 'specAlignment'
                        ? 'Spec'
                        : d.id === 'evidenceConfidence'
                          ? 'Evidence'
                          : d.id === 'security'
                            ? 'Security'
                            : 'Logic'}
                    </div>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: 13, fontWeight: 700 }}>{d.score}</div>
                  </div>
                ))}
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--text)' }}>{res.notes}</div>

              {res.testCase.documentedLimitation && (
                <div className="limitation-box">
                  <strong>Why it fails (Transparent Limitation):</strong> {res.testCase.documentedLimitation}
                </div>
              )}

              <div className="mitigation-box">
                <strong>Mitigation / Next Step:</strong> {res.testCase.mitigationStrategy}
              </div>

              <div style={{ marginTop: 'auto', paddingTop: 4 }}>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => onLoadInVerifier(res.testCase.input)}
                >
                  Open in Verifier Playground (Test with Heuristic or Live LLM) →
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
