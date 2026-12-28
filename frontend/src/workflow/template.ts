/** Fills in {{step.field}} places. The same rules as backend/app/Workflows/Template.php. */
const PLACE = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)*)\s*\}\}/g;
const ONLY_PLACE = new RegExp(`^\\s*${PLACE.source}\\s*$`);

/** Stands in for the answers of a skipped step: every field is there and empty. */
export const SKIPPED = Symbol('skipped');

export const placesIn = (text: string): string[] => [...new Set([...text.matchAll(PLACE)].map((m) => m[1]!))];

export function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export class Template {
  readonly missing = new Set<string>();

  constructor(private readonly values: Record<string, unknown>) {}

  text(template: string): string {
    return template.replace(PLACE, (_, path: string) => toText(this.find(path)));
  }

  /** Like text(), but a template that is one single place keeps the value's own type. */
  value(template: string): unknown {
    const only = ONLY_PLACE.exec(template);
    return only ? this.find(only[1]!) : this.text(template);
  }

  private find(path: string): unknown {
    let value: unknown = this.values;
    for (const part of path.split('.')) {
      if (value === SKIPPED) return null;
      if (typeof value !== 'object' || value === null || !Object.hasOwn(value, part)) {
        this.missing.add(path);
        return null;
      }
      value = (value as Record<string, unknown>)[part];
    }
    return value === SKIPPED ? null : value;
  }
}
