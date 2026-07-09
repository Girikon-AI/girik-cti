/**
 * Response-envelope normalization.
 *
 * The backend has no uniform envelope, so normalization is per-endpoint. These
 * helpers cover the common shapes; individual resource methods pick the right one.
 */

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** URL-encode a path segment. */
export const enc = encodeURIComponent;

/** Unwrap a `{ data }` / `{ success, data }` envelope; pass bare bodies through. */
export function unwrap<T = unknown>(body: unknown): T {
  if (body && typeof body === 'object' && !Array.isArray(body) && 'data' in (body as Record<string, unknown>)) {
    return (body as Record<string, unknown>).data as T;
  }
  return body as T;
}

/**
 * Normalize the many list shapes into a single `Page<T>`:
 * bare array · `{data,total,page,limit,totalPages}` · `{…,totalRecords,totalPages}` ·
 * `{contacts,total}` · `{rows}` · `{numbers}` · `{data,meta:{total,page,limit,total_pages}}`.
 */
export function toPage<T = unknown>(body: unknown): Page<T> {
  const b = (body ?? {}) as Record<string, unknown>;
  const meta = (b.meta ?? {}) as Record<string, unknown>;

  const items: T[] = Array.isArray(body)
    ? (body as T[])
    : ((b.items ?? b.data ?? b.contacts ?? b.rows ?? b.numbers ?? []) as T[]);

  const num = (v: unknown, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };

  const total = num(b.total ?? b.totalRecords ?? meta.total, items.length);
  const page = num(b.page ?? meta.page, 1);
  const pageSize = num(b.limit ?? b.pageSize ?? meta.limit, items.length);
  const totalPages = num(
    b.totalPages ?? meta.total_pages,
    pageSize > 0 ? Math.ceil(total / pageSize) : 1,
  );

  return { items, total, page, pageSize, totalPages };
}
