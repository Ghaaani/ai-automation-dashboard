export interface Piece { kind: 'same' | 'added' | 'removed'; text: string }

/** Compares two texts word by word (longest common subsequence). Spaces stay with the word before them. */
export function diffWords(before: string, after: string): Piece[] {
  const a = before.match(/\S+\s*|\s+/g) ?? [];
  const b = after.match(/\S+\s*|\s+/g) ?? [];
  // The table grows with the product of both lengths. For very long texts, compare whole lines.
  if (a.length * b.length > 4_000_000) return pieces(before.split(/(?<=\n)/), after.split(/(?<=\n)/));
  return pieces(a, b);
}

function pieces(a: string[], b: string[]): Piece[] {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }

  const result: Piece[] = [];
  const push = (kind: Piece['kind'], text: string) => {
    const last = result.at(-1);
    if (last?.kind === kind) last.text += text;
    else result.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push('same', a[i++]!);
      j++;
    } else if (j >= b.length || (i < a.length && table[(i + 1) * width + j]! >= table[i * width + j + 1]!)) push('removed', a[i++]!);
    else push('added', b[j++]!);
  }
  return result;
}
