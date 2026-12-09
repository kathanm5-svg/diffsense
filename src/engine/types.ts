export type VerificationMode = 'heuristic' | 'openai-compatible' | 'gemini';

export type DimensionId = 'logic' | 'security' | 'specAlignment' | 'evidenceConfidence';

export type Verdict = 'VERIFIED' | 'NEEDS_REVIEW' | 'FLAGGED' | 'INSUFFICIENT_EVIDENCE';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type DimensionStatus = 'pass' | 'warn' | 'fail';

export interface VerificationInput {
  title: string;
  claim: string;
  diff: string;
  context?: string;
}

export interface Finding {
  id: string;
  dimension: DimensionId;
  severity: Severity;
  title: string;
  detail: string;
  lineRef?: string;
  recommendation: string;
}

export interface DimensionResult {
  id: DimensionId;
  label: string;
  score: number; // 0-100
  confidence: number; // 0-100
  status: DimensionStatus;
  summary: string;
}

export interface TraceStep {
  step: number;
  phase: 'PARSE' | 'CLAIM_DECOMPOSE' | 'ANALYZE' | 'CROSS_CHECK' | 'CALIBRATE';
  action: string;
  observation: string;
  durationMs: number;
}

export interface CalibrationMetrics {
  rawConfidence: number; // 0-100
  calibratedConfidence: number; // 0-100
  evidenceCoverage: number; // 0-100
  uncertaintyFactors: string[];
}

export interface VerificationReport {
  verdict: Verdict;
  overallScore: number; // 0-100
  mode: VerificationMode;
  modelName: string;
  timestamp: string;
  latencyMs: number;
  executiveSummary: string;
  dimensions: DimensionResult[];
  findings: Finding[];
  reasoningTrace: TraceStep[];
  calibration: CalibrationMetrics;
  limitationsTriggered: string[];
}

export interface LiveLlmConfig {
  provider: 'openai-compatible' | 'gemini';
  apiKey: string;
  model: string;
  baseUrl: string; // Used for openai-compatible
}

export interface DemoPreset {
  id: string;
  name: string;
  badge: string;
  expectedSignal: string;
  input: VerificationInput;
}

export interface BenchmarkCase {
  id: string;
  name: string;
  category: 'DETECTION_PASS' | 'INTENTIONAL_FAILURE';
  input: VerificationInput;
  expectedIdealVerdict: Verdict;
  expectedIdealFindingKeyword: string;
  documentedLimitation?: string;
  mitigationStrategy: string;
}

export interface BenchmarkResult {
  testCase: BenchmarkCase;
  report: VerificationReport;
  idealMatched: boolean;
  status: 'PASS' | 'KNOWN_FAILURE' | 'UNEXPECTED_FAIL';
  notes: string;
}
