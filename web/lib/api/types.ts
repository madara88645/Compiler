export type JsonObject = Record<string, unknown>;

export type ContextSuggestion = {
  path: string;
  name: string;
  reason: string;
};

export type ContextSnippet = {
  path: string;
  snippet: string;
  score?: number;
};

export type SecurityFinding = {
  type: string;
  original: string;
  masked: string;
};

export type SecurityMetadata = {
  is_safe: boolean;
  findings: SecurityFinding[];
  redacted_text: string;
};

export type CompileMetadata = JsonObject & {
  security?: SecurityMetadata;
  context_suggestions?: ContextSuggestion[];
  context_snippets?: ContextSnippet[];
  retrieval_status?: string;
  retrieval_note?: string;
};

export type CompilePolicy = {
  risk_level: string;
  risk_domains: string[];
  allowed_tools: string[];
  forbidden_tools: string[];
  sanitization_rules: string[];
  data_sensitivity: string;
  execution_mode: string;
};

export type DiagnosticItem = {
  severity: string;
  message: string;
  suggestion?: string;
  category: string;
};

export type CompileIr = JsonObject & {
  metadata?: CompileMetadata;
  policy?: CompilePolicy;
  diagnostics?: DiagnosticItem[];
  intents?: string[];
};

export type CritiqueIssue = {
  type: string;
  description: string;
  severity: string;
};

export type Critique = {
  verdict: string;
  score: number;
  issues: CritiqueIssue[];
  feedback: string;
};

export type ReadinessVerdict = "ready" | "clarify" | "risky" | "noise";

export type ReadinessSignal = {
  kind: "unverifiable_reference" | "vagueness" | "risk" | "noise";
  message: string;
};

export type ReadinessReport = {
  verdict: ReadinessVerdict;
  signals: ReadinessSignal[];
  questions: string[];
};

export type CompileResponse = {
  system_prompt: string;
  user_prompt: string;
  plan: string;
  expanded_prompt: string;
  system_prompt_v2?: string | null;
  user_prompt_v2?: string | null;
  plan_v2?: string | null;
  expanded_prompt_v2?: string | null;
  ir: CompileIr;
  ir_v2?: CompileIr;
  processing_ms: number;
  request_id?: string;
  heuristic_version?: string;
  heuristic2_version?: string;
  trace?: string[];
  critique?: Critique | null;
  readiness?: ReadinessReport | null;
  readiness_markdown: string;
};

export type CompileMode = "conservative" | "default";

export type CompileRequest = {
  model?: string;
  text: string;
  diagnostics: boolean;
  trace?: boolean;
  v2: boolean;
  render_v2_prompts: boolean;
  record_analytics?: boolean;
  user_level?: string;
  task_type?: string;
  tags?: string[];
  mode: CompileMode;
  /** Opt-in: include local persisted RAG snippets for this compile request. */
  enable_context_retrieval?: boolean;
};

export type RagUploadRequest = {
  filename: string;
  relative_path?: string;
  content: string;
};

export type RagUploadResponse = {
  ingested_docs: number;
  total_chunks: number;
  elapsed_ms: number;
  filename: string;
  success: boolean;
  num_chunks: number;
  message: string;
};

export type RagIngestRequest = {
  paths: string[];
};

export type RagIngestResponse = {
  ingested_docs: number;
  total_chunks: number;
  elapsed_ms: number;
};

export type RagSearchRequest = {
  query: string;
  limit: number;
};

export type RagSearchResult = {
  path: string;
  snippet: string;
  score: number;
};

export type RagStats = {
  docs: number;
  chunks: number;
  total_bytes: number;
  avg_bytes?: number;
  largest?: Array<{ path: string; size: number }>;
};

export type GitHubRepoContextPayload = {
  normalized_repo_url: string;
  repo_full_name: string;
  default_branch: string | null;
  summary: string;
  highlights: string[];
  files_used: string[];
  detected_stack: string[];
};

export type GeneratorExampleCodeMetadata = {
  authoring?: import("../authoring").AuthoringReport | null;
  example_code_requested: boolean;
  example_code_present: boolean;
  example_code_warning: string | null;
};

export type AgentGeneratorResponse = GeneratorExampleCodeMetadata & {
  system_prompt: string;
};

export type SkillGeneratorResponse = GeneratorExampleCodeMetadata & {
  skill_definition: string;
};
