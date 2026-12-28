/** What the server sends. Kept next to backend/app/Http/Resources, which writes it. */

export type StepType = 'start' | 'ai' | 'condition' | 'http' | 'n8n' | 'text' | 'wait' | 'notify' | 'result';
export type Branch = 'yes' | 'no' | null;
export type FieldType = 'text' | 'number' | 'boolean' | 'choice';

export interface Row {
  name: string;
  value?: string;
  type?: FieldType;
  required?: boolean;
  sample?: string;
  description?: string;
  options?: string[];
}

export interface StepConfig {
  fields?: Row[];
  headers?: Row[];
  variables?: Row[];
  [key: string]: unknown;
}

export interface GraphNode {
  id: string;
  type: StepType;
  label: string;
  position: { x: number; y: number };
  config: StepConfig;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  branch: Branch;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface Issue {
  level: 'error' | 'warning';
  code: string;
  node: string | null;
  message: string;
}

export type RunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timed_out';
export type StepStatus = 'pending' | 'queued' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'skipped' | 'cancelled';
export type Trigger = 'manual' | 'webhook' | 'retry';

export interface Settings {
  daily_token_limit: number;
  default_model: string;
  notify_on_success: boolean;
}

export interface User {
  id: number;
  name: string;
  email: string;
  settings: Settings;
}

export interface Model {
  id: string;
  label: string;
  input: number;
  output: number;
}

export interface Meta {
  registration_open: boolean;
  models: Model[];
  prices_checked_on: string;
  max_daily_token_limit: number;
  max_wait_seconds: number;
}

export interface PromptVersion {
  number: number;
  system: string;
  body: string;
  places: string[];
  note: string;
  restored_from: number | null;
  created_at: string;
}

export interface Prompt {
  id: number;
  title: string;
  description: string;
  category: string | null;
  tags: string[];
  is_favorite: boolean;
  draft_system: string;
  draft_body: string;
  places: string[];
  latest_version: number;
  versions?: PromptVersion[];
  updated_at: string;
}

export interface Facets {
  categories: { id: number; name: string; prompts_count: number }[];
  tags: { id: number; name: string; prompts_count: number }[];
}

export interface ChatSession {
  id: number;
  title: string;
  model: string;
  system: string;
  updated_at: string;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  status: 'complete' | 'failed' | 'cut_short';
  error: string | null;
  provider: string | null;
  tokens: number | null;
  created_at: string;
}

export interface Workflow {
  id: number;
  name: string;
  description: string;
  graph: Graph;
  revision: number;
  runs_count: number;
  webhook_enabled: boolean;
  latest_run: { id: string; status: RunStatus; created_at: string } | null;
  updated_at: string;
}

export interface RunStep {
  node_id: string;
  type: StepType;
  label: string;
  status: StepStatus;
  attempt: number;
  reused: boolean;
  input: Record<string, unknown> | null;
  output: Record<string, unknown> | null;
  error: string | null;
  available_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
}

export interface RunEvent {
  seq: number;
  level: 'info' | 'warning' | 'error';
  node_id: string | null;
  message: string;
  at: string;
}

export interface Run {
  id: string;
  workflow: { id: number; name: string; revision: number };
  status: RunStatus;
  trigger: Trigger;
  retry_of: string | null;
  revision: number;
  input: Record<string, unknown>;
  output: Record<string, unknown> | null;
  error: string | null;
  error_node: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  graph?: Graph;
  steps?: RunStep[];
  events?: RunEvent[];
  usage?: { tokens: number; cost_micros: number | null; demo: boolean };
}

export interface Timing {
  id: string;
  status: RunStatus;
  created_at: string;
  duration_ms: number;
  steps: { node_id: string; label: string; status: StepStatus; from: number; to: number }[];
}

export interface Hook {
  url: string;
  enabled: boolean;
  last_used_at: string | null;
  secret?: string;
}

export interface Connection {
  id: number;
  name: string;
  host: string;
  last_ok_at: string | null;
  secret?: string;
}

export interface AiKeyStatus {
  provider: 'openai' | 'demo';
  own_key: { last_four: string; checked_at: string | null } | null;
  tokens_today: number;
}

export interface Notice {
  id: number;
  type: 'run_failed' | 'run_succeeded' | 'usage_alert' | 'workflow';
  title: string;
  body: string;
  run_id: string | null;
  read: boolean;
  created_at: string;
}

export interface RunDay { day: string; succeeded: number; failed: number; cancelled: number }

export interface Line {
  id: number;
  name: string;
  graph: Graph;
  run: { id: string; status: RunStatus; created_at: string; duration_ms: number | null; steps: Record<string, StepStatus> } | null;
}

export interface Dashboard {
  lines: Line[];
  active: Run[];
  recent: Run[];
  problems: Run[];
  week: RunDay[];
  counts: { workflows: number; prompts: number; runs: number };
}

export interface Sums { calls: number; input_tokens: number; output_tokens: number; cost_micros: number; unpriced: number }

export interface Usage {
  from: string;
  totals: Sums;
  days: ({ day: string } & Sums)[];
  models: ({ provider: string; model: string } & Sums)[];
  sources: ({ source: string } & Sums)[];
  workflows: ({ id: number; name: string } & Sums)[];
  runs: { by_status: Partial<Record<RunStatus, number>>; by_day: RunDay[]; median_ms: number | null };
}

export interface Page<T> {
  data: T[];
  meta: { current_page: number; last_page: number; total: number };
}
