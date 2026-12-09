import { useState } from 'react';
import type { VerificationReport } from '../engine/types';

interface ReportPanelProps {
  report: VerificationReport | null;
  loading: boolean;
  error: string | null;
}

export function ReportPanel({ report, loading, error }: ReportPanelProps) {
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyJson = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  if (loading) {
    return (
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Verification Report</h2>
        </div>
        <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          Running 4-dimension verification and calibrating confidence...
        </p>
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">Verification Report</h2>
        {report && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-ghost" onClick={() => setShowJson((s) => !s)}>
              {showJson ? 'Hide Raw JSON' : 'Inspect Raw JSON'}
            </button>
            <button type="button" className="btn-ghost" onClick={handleCopyJson}>
              {copied ? 'Copied!' : 'Copy JSON'}
            </button>
          </div>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}

      {!report ? (
        <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          Select a preset or paste a PR diff and claim, then click <strong>Run Verification</strong>.
        </p>
      ) : (
        <>
          {/* Verdict Banner */}
          <div className={`verdict-banner ${report.verdict}`}>
            <div style={{ flex: '1 1 260px' }}>
              <span className="verdict-pill">{report.verdict.replace('_', ' ')}</span>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>{report.executiveSummary}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                Model: <code>{report.modelName}</code> • Latency: <code>{report.latencyMs}ms</code>
              </div>
            </div>
            <div className="score-box">
              <div className="score-big">{report.overallScore}</div>
              <div className="score-sub">OVERALL / 100</div>
            </div>
          </div>

          {/* 4 Structured Dimensions */}
          <div className="dim-grid">
            {report.dimensions.map((dim) => (
              <div key={dim.id} className="dim-card">
                <div className="dim-head">
                  <span className="dim-label">{dim.label}</span>
                  <span className="dim-score">{dim.score}/100</span>
                </div>
                <div className="bar-track">
                  <div className={`bar-fill ${dim.status}`} style={{ width: `${dim.score}%` }} />
                </div>
                <p className="dim-summary">{dim.summary}</p>
                <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 6 }}>
                  Dimension confidence: {dim.confidence}%
                </div>
              </div>
            ))}
          </div>

          {/* Confidence Calibration */}
          <div className="section-box">
            <h3 className="section-title">
              <span>Confidence Calibration</span>
              <span style={{ fontFamily: 'var(--mono)', color: 'var(--text)' }}>
                Calibrated: {report.calibration.calibratedConfidence}%
              </span>
            </h3>

            <div className="cal-row">
              <div className="cal-meta">
                <span>Raw Confidence</span>
                <span>{report.calibration.rawConfidence}%</span>
              </div>
              <div className="bar-track">
                <div className="bar-fill cyan" style={{ width: `${report.calibration.rawConfidence}%` }} />
              </div>
            </div>

            <div className="cal-row">
              <div className="cal-meta">
                <span>Calibrated Confidence (post-uncertainty penalty)</span>
                <span>{report.calibration.calibratedConfidence}%</span>
              </div>
              <div className="bar-track">
                <div
                  className="bar-fill violet"
                  style={{ width: `${report.calibration.calibratedConfidence}%` }}
                />
              </div>
            </div>

            <div className="cal-row" style={{ marginBottom: 0 }}>
              <div className="cal-meta">
                <span>Evidence Coverage</span>
                <span>{report.calibration.evidenceCoverage}%</span>
              </div>
              <div className="bar-track" style={{ marginBottom: 0 }}>
                <div className="bar-fill pass" style={{ width: `${report.calibration.evidenceCoverage}%` }} />
              </div>
            </div>

            {report.calibration.uncertaintyFactors.length > 0 && (
              <ul className="alert-list">
                {report.calibration.uncertaintyFactors.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            )}
          </div>

          {/* Known Limitations Triggered */}
          {report.limitationsTriggered.length > 0 && (
            <div className="limitation-box" style={{ marginBottom: 14 }}>
              <strong>Known Verifier Limitation Triggered:</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {report.limitationsTriggered.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Findings */}
          <div className="section-box">
            <h3 className="section-title">
              <span>Findings ({report.findings.length})</span>
            </h3>
            {report.findings.length === 0 ? (
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--emerald)' }}>
                No issues or claim contradictions detected across the 4 verification dimensions.
              </p>
            ) : (
              report.findings.map((f) => (
                <div key={f.id} className={`finding-item ${f.severity}`}>
                  <div className="finding-head">
                    <span className={`sev-badge ${f.severity}`}>{f.severity}</span>
                    <strong style={{ fontSize: 13 }}>{f.title}</strong>
                    {f.lineRef && <span className="line-ref">{f.lineRef}</span>}
                  </div>
                  <p className="finding-detail">{f.detail}</p>
                  <p className="finding-rec">
                    <strong>Fix:</strong> {f.recommendation}
                  </p>
                </div>
              ))
            )}
          </div>

          {/* Reasoning Trace */}
          <div className="section-box">
            <h3 className="section-title">
              <span>Step-by-Step Reasoning Trace ({report.reasoningTrace.length} steps)</span>
            </h3>
            <div className="trace-list">
              {report.reasoningTrace.map((step) => (
                <div key={step.step} className="trace-step">
                  <div>
                    <div className="trace-phase">
                      {step.step}. {step.phase}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{step.durationMs}ms</div>
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, marginBottom: 2 }}>{step.action}</div>
                    <div style={{ color: 'var(--text-muted)' }}>{step.observation}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Raw Structured JSON */}
          {showJson && (
            <div className="section-box" style={{ marginBottom: 0 }}>
              <h3 className="section-title">
                <span>Structured JSON Output</span>
              </h3>
              <pre className="json-pre">{JSON.stringify(report, null, 2)}</pre>
            </div>
          )}
        </>
      )}
    </div>
  );
}
