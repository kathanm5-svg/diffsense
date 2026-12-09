import { useState } from 'react';
import { DEMO_PRESETS } from './engine/presets';
import { verifyWithHeuristic } from './engine/heuristicVerifier';
import { verifyWithLiveLlm } from './engine/llmVerifier';
import type { LiveLlmConfig, VerificationInput, VerificationReport } from './engine/types';
import { DiffPreview } from './components/DiffPreview';
import { ReportPanel } from './components/ReportPanel';
import { BenchmarkTab } from './components/BenchmarkTab';
import { MethodTab } from './components/MethodTab';

type ActiveTab = 'verifier' | 'benchmarks' | 'method';
type EngineChoice = 'heuristic' | 'live';

const DEFAULT_PRESET = DEMO_PRESETS[0];

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('verifier');
  const [engineChoice, setEngineChoice] = useState<EngineChoice>('heuristic');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(DEFAULT_PRESET.id);

  const [input, setInput] = useState<VerificationInput>(DEFAULT_PRESET.input);
  const [diffViewMode, setDiffViewMode] = useState<'edit' | 'preview'>('edit');

  const [llmConfig, setLlmConfig] = useState<LiveLlmConfig>({
    provider: 'openai-compatible',
    apiKey: '',
    model: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
  });

  const [report, setReport] = useState<VerificationReport | null>(() => verifyWithHeuristic(DEFAULT_PRESET.input));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runVerification = async (targetInput: VerificationInput, choice: EngineChoice = engineChoice) => {
    setError(null);
    if (choice === 'heuristic') {
      const result = verifyWithHeuristic(targetInput);
      setReport(result);
      return;
    }

    setLoading(true);
    try {
      const result = await verifyWithLiveLlm(targetInput, llmConfig);
      setReport(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Live LLM request failed.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = DEMO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setInput(preset.input);
    if (engineChoice === 'heuristic') {
      setReport(verifyWithHeuristic(preset.input));
      setError(null);
    }
  };

  const handleLoadFromBenchmark = (benchInput: VerificationInput) => {
    setSelectedPresetId(null);
    setInput(benchInput);
    setActiveTab('verifier');
    if (engineChoice === 'heuristic') {
      setReport(verifyWithHeuristic(benchInput));
      setError(null);
    }
  };

  const handleProviderSwitch = (provider: LiveLlmConfig['provider']) => {
    setLlmConfig((prev) => ({
      ...prev,
      provider,
      model: provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini',
    }));
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">DS</div>
          <div>
            <h1>
              DiffSense <span className="brand-tag">AI OpenBuild</span>
            </h1>
            <p>AI Claim &amp; Code-Diff Verifier • 4-Dimension Rubric + Confidence Calibration</p>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Primary navigation">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'verifier' ? 'active' : ''}`}
            onClick={() => setActiveTab('verifier')}
          >
            Verifier Playground
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'benchmarks' ? 'active' : ''}`}
            onClick={() => setActiveTab('benchmarks')}
          >
            Failure Cases &amp; Benchmarks (4)
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'method' ? 'active' : ''}`}
            onClick={() => setActiveTab('method')}
          >
            Method &amp; Architecture
          </button>
        </nav>
      </header>

      {activeTab === 'verifier' && (
        <>
          <div className="control-bar">
            <div className="mode-switch">
              <button
                type="button"
                className={`mode-btn ${engineChoice === 'heuristic' ? 'active' : ''}`}
                onClick={() => {
                  setEngineChoice('heuristic');
                  setError(null);
                  setReport(verifyWithHeuristic(input));
                }}
              >
                <span className={`dot ${engineChoice === 'heuristic' ? 'green' : ''}`} />
                Built-in Heuristic + Trace Mode (No API Key)
              </button>
              <button
                type="button"
                className={`mode-btn ${engineChoice === 'live' ? 'active' : ''}`}
                onClick={() => {
                  setEngineChoice('live');
                  setError(null);
                }}
              >
                <span className={`dot ${engineChoice === 'live' ? 'cyan' : ''}`} />
                Live LLM Mode (BYOK OpenAI / Gemini)
              </button>
            </div>
          </div>

          {engineChoice === 'live' && (
            <div className="byok-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <strong style={{ fontSize: 13 }}>Bring Your Own Key (Direct Browser Fetch)</strong>
                <p className="byok-note">
                  Keys stay in memory only and are never stored or sent to any third-party backend.
                </p>
              </div>
              <div className="byok-grid">
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="llm-provider">Provider</label>
                  <select
                    id="llm-provider"
                    className="select"
                    value={llmConfig.provider}
                    onChange={(e) => handleProviderSwitch(e.target.value as LiveLlmConfig['provider'])}
                  >
                    <option value="openai-compatible">OpenAI-Compatible (OpenAI / OpenRouter / Groq / Ollama)</option>
                    <option value="gemini">Google Gemini API</option>
                  </select>
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="llm-model">Model</label>
                  <input
                    id="llm-model"
                    className="input"
                    value={llmConfig.model}
                    onChange={(e) => setLlmConfig((c) => ({ ...c, model: e.target.value }))}
                    placeholder={llmConfig.provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini'}
                  />
                </div>

                {llmConfig.provider === 'openai-compatible' && (
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="llm-baseurl">Base URL</label>
                    <input
                      id="llm-baseurl"
                      className="input"
                      value={llmConfig.baseUrl}
                      onChange={(e) => setLlmConfig((c) => ({ ...c, baseUrl: e.target.value }))}
                      placeholder="https://api.openai.com/v1"
                    />
                  </div>
                )}

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="llm-key">API Key</label>
                  <input
                    id="llm-key"
                    type="password"
                    className="input"
                    value={llmConfig.apiKey}
                    onChange={(e) => setLlmConfig((c) => ({ ...c, apiKey: e.target.value }))}
                    placeholder={llmConfig.provider === 'gemini' ? 'AIza...' : 'sk-...'}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Presets */}
          <div className="preset-strip" role="list" aria-label="Pre-loaded PR diff presets">
            {DEMO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`preset-card ${selectedPresetId === preset.id ? 'active' : ''}`}
                onClick={() => handleSelectPreset(preset.id)}
              >
                <div className="preset-top">
                  <span className="preset-name">{preset.name}</span>
                  <span className="preset-badge">{preset.badge}</span>
                </div>
                <div className="preset-signal">{preset.expectedSignal}</div>
              </button>
            ))}
          </div>

          <div className="workspace-grid">
            {/* Left: Input Panel */}
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">PR Diff &amp; Technical Claim Input</h2>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={loading}
                  onClick={() => runVerification(input)}
                >
                  {loading
                    ? 'Verifying...'
                    : engineChoice === 'live'
                      ? 'Verify with Live LLM'
                      : 'Run Heuristic Verification'}
                </button>
              </div>

              <div className="field">
                <label htmlFor="pr-title">PR / Change Title</label>
                <input
                  id="pr-title"
                  className="input"
                  value={input.title}
                  onChange={(e) => {
                    setSelectedPresetId(null);
                    setInput((prev) => ({ ...prev, title: e.target.value }));
                  }}
                />
              </div>

              <div className="field">
                <label htmlFor="pr-claim">Stated Technical Claim / Acceptance Spec</label>
                <textarea
                  id="pr-claim"
                  className="textarea"
                  rows={3}
                  value={input.claim}
                  onChange={(e) => {
                    setSelectedPresetId(null);
                    setInput((prev) => ({ ...prev, claim: e.target.value }));
                  }}
                  placeholder="Describe what the PR claims to fix, enforce, or optimize..."
                />
              </div>

              <div className="field">
                <label htmlFor="pr-context">Optional Runtime / Architecture Context</label>
                <input
                  id="pr-context"
                  className="input"
                  value={input.context ?? ''}
                  onChange={(e) => {
                    setSelectedPresetId(null);
                    setInput((prev) => ({ ...prev, context: e.target.value }));
                  }}
                  placeholder="e.g., PostgreSQL pool, Redis cache, runs behind API gateway..."
                />
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="pr-diff">
                  <span>Unified Diff or Code Snippet</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setDiffViewMode((m) => (m === 'edit' ? 'preview' : 'edit'))}
                    >
                      {diffViewMode === 'edit' ? 'Syntax Diff View' : 'Edit Raw Diff'}
                    </button>
                  </div>
                </label>
                {diffViewMode === 'edit' ? (
                  <textarea
                    id="pr-diff"
                    className="textarea mono"
                    rows={15}
                    value={input.diff}
                    onChange={(e) => {
                      setSelectedPresetId(null);
                      setInput((prev) => ({ ...prev, diff: e.target.value }));
                    }}
                    spellCheck={false}
                  />
                ) : (
                  <DiffPreview diff={input.diff} />
                )}
              </div>
            </div>

            {/* Right: Report Panel */}
            <ReportPanel report={report} loading={loading} error={error} />
          </div>
        </>
      )}

      {activeTab === 'benchmarks' && <BenchmarkTab onLoadInVerifier={handleLoadFromBenchmark} />}

      {activeTab === 'method' && <MethodTab />}

      <footer className="footer-note">
        <span>DiffSense — Built for AI OpenBuild Hackathon (Vite + React + TypeScript + Vitest)</span>
        <span>Dual-Mode: Zero-Key Deterministic Heuristic + Trace Mode &amp; BYOK Live LLM (OpenAI / Gemini)</span>
      </footer>
    </div>
  );
}
