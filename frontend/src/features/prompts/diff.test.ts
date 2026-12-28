import { describe, expect, it } from 'vitest';
import { diffWords } from './diff';

const old = (a: string, b: string) => diffWords(a, b).filter((p) => p.kind !== 'added').map((p) => p.text).join('');
const fresh = (a: string, b: string) => diffWords(a, b).filter((p) => p.kind !== 'removed').map((p) => p.text).join('');

describe('comparing two versions', () => {
  it('marks only the words that changed', () => {
    expect(diffWords('Write a short reply.', 'Write a friendly short reply.')).toEqual([
      { kind: 'same', text: 'Write a ' }, { kind: 'added', text: 'friendly ' }, { kind: 'same', text: 'short reply.' },
    ]);
  });

  it.each([['', 'new text'], ['old text', ''], ['one two three', 'three two one'], ['a\n\nb  c', 'a\nb c\n'], ['same', 'same']])('gives both texts back unchanged: %j and %j', (a, b) => {
    expect(old(a, b)).toBe(a);
    expect(fresh(a, b)).toBe(b);
  });

  it('stays quick on long texts', () => {
    const long = Array.from({ length: 6000 }, (_, i) => `word${i}${i % 9 ? ' ' : '\n'}`).join('');
    const started = performance.now();
    expect(fresh(long, `${long}end`)).toBe(`${long}end`);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
