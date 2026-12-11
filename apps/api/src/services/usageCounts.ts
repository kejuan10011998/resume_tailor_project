import { prisma } from 'database';

/**
 * Count all ParsedJobCache rows for the user (parsed, closed, error, failed all included).
 */
export async function getUsableJdParseCount(
  userId: string,
  since?: Date
): Promise<number> {
  type Row = { count: bigint };
  const rows = since
    ? await prisma.$queryRaw<Row[]>`
        SELECT COUNT(*)::bigint as count FROM parsed_job_caches
        WHERE user_id = ${userId}
        AND updated_at >= ${since}
      `
    : await prisma.$queryRaw<Row[]>`
        SELECT COUNT(*)::bigint as count FROM parsed_job_caches
        WHERE user_id = ${userId}
      `;
  const count = rows[0]?.count;
  return count != null ? Number(count) : 0;
}

type DayCountRow = { day: Date | string; count: bigint };

/**
 * Per-day counts of JD parses for analytics (all statuses: parsed, closed, error, failed).
 */
export async function getUsableJdParseCountByDay(
  userId: string,
  since: Date
): Promise<{ date: string; count: number }[]> {
  const rows = await prisma.$queryRaw<DayCountRow[]>`
    SELECT date_trunc('day', updated_at)::date as day, COUNT(*)::bigint as count
    FROM parsed_job_caches
    WHERE user_id = ${userId}
    AND updated_at >= ${since}
    GROUP BY date_trunc('day', updated_at)::date
    ORDER BY day ASC
  `;
  return rows.map((r) => ({
    date: new Date(r.day).toISOString().slice(0, 10),
    count: Number(r.count ?? 0),
  }));
}
