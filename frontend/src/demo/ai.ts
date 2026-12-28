import type { Row } from '@/api/types';

/** The same fixed rules as backend/app/Ai/DemoProvider.php. No model is called. */
const HINTS: Record<string, string[]> = {
  urgent: ['urgent', 'asap', 'immediately', 'blocked', 'cannot', "can't", 'today', 'broken', 'refund', 'angry', 'bloqu', 'aujourd'],
  high: ['urgent', 'asap', 'immediately', 'blocked', 'today', 'broken'],
  billing: ['invoice', 'refund', 'charge', 'charged', 'payment', 'paid', 'price', 'facture', 'paiement'],
  delivery: ['deliver', 'delivery', 'parcel', 'shipping', 'arrive', 'late', 'livraison', 'colis'],
  technical: ['error', 'bug', 'crash', 'login', 'password', 'broken', 'connexion', 'erreur'],
  complaint: ['angry', 'disappointed', 'unacceptable', 'refund', 'complain', 'broken'],
  positive: ['thank', 'great', 'love', 'perfect', 'happy', 'merci'],
  negative: ['angry', 'bad', 'late', 'broken', 'refund', 'disappointed'],
  yes: ['yes', 'interested', 'want', 'would like'],
};

export const countTokens = (text: string) => Math.max(1, Math.ceil(text.length / 4));

const sentences = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat ? flat.split(/(?<=[.!?؟])\s+/) : [];
};

/** The part after the last blank line or "Message:" is usually the text to work on. */
const subject = (question: string) => {
  const last = question.split(/\n\s*\n|(?:message|text|email)\s*:\s*/i).at(-1)!.trim();
  return last || question;
};

const pointsTo = (option: string, text: string) => (HINTS[option] ?? [option]).some((hint) => text.includes(hint));

function value(field: Row, question: string): unknown {
  const text = subject(question).toLowerCase();
  switch (field.type ?? 'text') {
    case 'number':
      return Number((/\d+(?:[.,]\d+)?/.exec(text)?.[0] ?? '0').replace(',', '.'));
    case 'boolean':
      return pointsTo('urgent', text);
    case 'choice':
      return (field.options ?? []).find((o) => pointsTo(o.toLowerCase(), text)) ?? field.options?.at(-1) ?? '';
    default: {
      const first = sentences(subject(question))[0] ?? 'nothing to read';
      return `Demo: ${first.length > 140 ? `${first.slice(0, 139)}…` : first}`;
    }
  }
}

export interface DemoAnswer { text: string; data: Record<string, unknown> | null; input: number; output: number }

export function answer(system: string, messages: string[], fields: Row[] = []): DemoAnswer {
  const question = (messages.at(-1) ?? '').trim();
  let data: Record<string, unknown> | null = null;
  let text: string;

  if (fields.length) {
    data = Object.fromEntries(fields.map((f) => [f.name, value(f, question)]));
    text = JSON.stringify(data);
  } else {
    const parts = sentences(question);
    text = parts.length
      ? `Demo answer, no AI model was called. I read ${question.split(/\s+/).length} words. The main part is: “${parts.slice(0, 2).join(' ')}” Add an OpenAI key in Settings to get a real answer here.`
      : 'Demo answer. There was no text to work with.';
  }
  return { text, data, input: countTokens(`${system} ${messages.join(' ')}`), output: countTokens(text) };
}
