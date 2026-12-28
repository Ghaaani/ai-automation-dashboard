import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);

// jsdom has no layout, so the canvas gets fixed sizes: a window of 1000 by 700 and steps of 216 by 72.
class SizeOnce {
  constructor(private tell: ResizeObserverCallback) {}
  observe(target: Element) {
    queueMicrotask(() => this.tell([{ target, contentRect: { width: (target as HTMLElement).offsetWidth, height: (target as HTMLElement).offsetHeight } } as ResizeObserverEntry], this as unknown as ResizeObserver));
  }
  unobserve() {}
  disconnect() {}
}
class NoObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= SizeOnce as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??= NoObserver as unknown as typeof IntersectionObserver;
if (typeof window !== 'undefined') {
  const size = (step: number, handle: number, other: number) => ({ configurable: true, get(this: HTMLElement) { return this.closest('.react-flow__handle') ? handle : this.closest('.react-flow__node') ? step : other; } });
  Object.defineProperties(HTMLElement.prototype, { offsetWidth: size(216, 20, 1000), offsetHeight: size(72, 20, 700) });
  window.DOMMatrixReadOnly ??= class { m22 = 1; } as unknown as typeof DOMMatrixReadOnly;
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
}
