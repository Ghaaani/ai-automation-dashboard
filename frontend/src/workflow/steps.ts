import type { Graph, GraphNode, StepConfig, StepType } from '@/api/types';

export interface StepInfo {
  type: StepType;
  name: string;
  hint: string;
  /** Start of the id, which people also see inside {{places}}. */
  prefix: string;
  config: () => StepConfig;
}

export const STEPS: StepInfo[] = [
  { type: 'start', name: 'Start', hint: 'What a run begins with', prefix: 'start', config: () => ({ fields: [{ name: 'message', type: 'text', required: true, sample: '' }] }) },
  { type: 'ai', name: 'Ask AI', hint: 'Write, sort, sum up or extract', prefix: 'ai', config: () => ({ system: '', prompt: '', answer: 'text', fields: [], max_tokens: 800, retries: 2 }) },
  { type: 'condition', name: 'Yes or no', hint: 'Choose between two paths', prefix: 'check', config: () => ({ left: '', operator: 'equals', right: '' }) },
  { type: 'http', name: 'Call a web address', hint: 'Get or send data over the web', prefix: 'call', config: () => ({ method: 'GET', url: '', headers: [], fields: [], retries: 2 }) },
  { type: 'n8n', name: 'Send to n8n', hint: 'Start one of your n8n workflows', prefix: 'n8n', config: () => ({ connection_id: null, fields: [], retries: 2 }) },
  { type: 'text', name: 'Write text', hint: 'Put pieces together', prefix: 'text', config: () => ({ text: '' }) },
  { type: 'wait', name: 'Wait', hint: 'Pause up to two minutes', prefix: 'wait', config: () => ({ seconds: 5 }) },
  { type: 'notify', name: 'Notify me', hint: 'Message in your notifications', prefix: 'notify', config: () => ({ title: '', message: '' }) },
  { type: 'result', name: 'Result', hint: 'What the run gives back', prefix: 'result', config: () => ({ fields: [{ name: 'answer', value: '' }] }) },
];

export const stepInfo = (type: StepType): StepInfo => STEPS.find((s) => s.type === type)!;
export const labelOf = (node: Pick<GraphNode, 'label' | 'type'>): string => node.label?.trim() || stepInfo(node.type).name;

/** The fields later steps can read from this one. */
export function outputsOf(node: GraphNode): string[] {
  const names = (node.config.fields ?? []).map((f) => f.name).filter(Boolean);
  switch (node.type) {
    case 'start':
    case 'result':
      return names;
    case 'ai':
      return node.config.answer === 'fields' ? names : ['text'];
    case 'condition':
      return ['answer'];
    case 'http':
    case 'n8n':
      return ['status', 'body'];
    case 'text':
      return ['text'];
    case 'wait':
      return ['seconds'];
    case 'notify':
      return ['title'];
  }
}

/** A few words under the name of a step on the canvas. */
export function summaryOf(node: GraphNode): string {
  const c = node.config;
  const text = (key: string) => String(c[key] ?? '').replace(/\s+/g, ' ').trim();
  const names = (c.fields ?? []).map((f) => f.name).filter(Boolean).join(', ');
  switch (node.type) {
    case 'start':
      return names || 'No input';
    case 'ai':
      return c.answer === 'fields' ? names || 'No fields yet' : c.prompt_id ? 'Prompt from the library' : text('prompt') || 'No question yet';
    case 'condition':
      return text('left') ? `${text('left').replace(/[{}]/g, '')} ${OPERATORS[text('operator')] ?? ''} ${text('right')}`.trim() : 'Nothing to compare yet';
    case 'http':
      return text('url') ? `${text('method')} ${text('url').replace(/^https?:\/\//, '')}` : 'No address yet';
    case 'n8n':
      return c.connection_id ? names || 'No data' : 'No connection yet';
    case 'text':
      return text('text') || 'Empty';
    case 'wait':
      return `${text('seconds')} seconds`;
    case 'notify':
      return text('title') || 'No title yet';
    case 'result':
      return names || 'Nothing yet';
  }
}

export const OPERATORS: Record<string, string> = {
  equals: 'is', not_equals: 'is not', contains: 'contains', not_contains: 'does not contain',
  greater_than: 'is more than', less_than: 'is less than', is_empty: 'is empty', is_not_empty: 'is not empty',
};

/** Config objects that were empty come back from PHP as []. Make them objects again. */
export const cleanGraph = (graph: Graph): Graph => ({
  nodes: graph.nodes.map((n) => ({ ...n, label: n.label ?? '', config: Array.isArray(n.config) ? {} : n.config })),
  edges: graph.edges.map((e) => ({ ...e, branch: e.branch ?? null })),
});
