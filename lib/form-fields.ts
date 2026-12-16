import 'server-only';

/** Thrown for input the applicant can fix; the routes turn it into a 400 with this message. */
export class FieldError extends Error {}

/**
 * Trims a submitted value and checks it fits its database column.
 * Too-long values used to reach Postgres and come back as a 500.
 */
export function field(value: unknown, label: string, max: number, required = true): string {
  const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  if (required && !text) throw new FieldError(`${label} is required.`);
  if (text.length > max) throw new FieldError(`${label} is too long (${text.length} characters, the limit is ${max}).`);
  return text;
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Parses a JSON array of strings sent in a multipart field; anything else counts as empty. */
export function stringList(value: unknown): string[] {
  try {
    const parsed = JSON.parse(typeof value === 'string' ? value : '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Runs a database write, retrying once when the connection to Neon drops.
 * Postgres errors (they carry a `code`) are not retried: they would fail again.
 */
export async function withRetry<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    // Drizzle wraps the driver's error in `cause`.
    const source = (error as { cause?: unknown })?.cause ?? error;
    if ((source as { code?: string })?.code) throw error;
    console.warn('Database write failed, retrying once:', error);
    return write();
  }
}
