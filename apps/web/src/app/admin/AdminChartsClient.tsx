'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { SectionCard } from '@/components/ui/SectionCard';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { inputBase, btnSecondary } from '@/components/ui/tokens';
import { RefreshCw } from 'lucide-react';

type SeriesPoint = {
  date: string;
  income: number;
  outcome: number;
  spentPlan: number;
  profit: number;
};

type ApiResponse = {
  groupBy: 'day' | 'month';
  series: SeriesPoint[];
};

type Props = {
  apiUrl: string;
  accessToken: string;
};

function usd(value: number): string {
  return `$${Number(value).toFixed(4)}`;
}

export function AdminChartsClient({ apiUrl, accessToken }: Props) {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [groupBy, setGroupBy] = useState<'day' | 'month'>('day');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set('groupBy', groupBy);
    if (fromDate) params.set('from', new Date(`${fromDate}T00:00:00.000Z`).toISOString());
    if (toDate) params.set('to', new Date(`${toDate}T23:59:59.999Z`).toISOString());
    return params.toString();
  }, [groupBy, fromDate, toDate]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/admin/analytics/series?${query}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      const body = (await res.json().catch(() => ({}))) as ApiResponse | { error?: string; details?: string };
      if (!res.ok) {
        setError((body as { error?: string; details?: string }).details ?? (body as { error?: string }).error ?? 'Failed to load');
        setData(null);
        return;
      }
      setData(body as ApiResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load charts');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [apiUrl, accessToken, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const chartData = useMemo(() => {
    if (!data?.series?.length) return [];
    return data.series.map((p) => ({
      ...p,
      label:
        data.groupBy === 'month'
          ? new Date(p.date + '-01').toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
          : new Date(p.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    }));
  }, [data]);

  return (
    <div className="space-y-5">
      <SectionCard
        title="Chart controls"
        description="Group series by day or month, narrow the date range, then refresh."
        action={
          <button type="button" className={`${btnSecondary} w-full sm:w-auto`} onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        }
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-end">
          <div className="space-y-2">
            <span className="text-2xs font-semibold uppercase tracking-wider text-slate-500">Granularity</span>
            <SegmentedControl
              value={groupBy}
              onChange={setGroupBy}
              options={[
                { value: 'day', label: 'Per day' },
                { value: 'month', label: 'Per month' },
              ]}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <div>
              <label className="mb-1 block text-2xs font-semibold uppercase tracking-wider text-slate-500">
                From
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className={inputBase}
                aria-label="From date"
              />
            </div>
            <div>
              <label className="mb-1 block text-2xs font-semibold uppercase tracking-wider text-slate-500">To</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className={inputBase}
                aria-label="To date"
              />
            </div>
          </div>
        </div>
      </SectionCard>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      ) : null}
      {loading ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white px-6 py-10 text-center text-sm font-medium text-slate-500 shadow-sm">
          Loading charts…
        </div>
      ) : null}

      {!loading && chartData.length > 0 ? (
        <SectionCard
          title="Income, spend & profit"
          description="Profit = Income − Outcome. Spent (plan) = user debits (JD parse + tailor). Outcome = AI request cost."
        >
          <div className="overflow-hidden rounded-xl border border-slate-100 bg-slate-50/40 p-2 sm:p-5">
            <div className="h-[50vh] min-h-[280px] max-h-[420px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `$${Number(v).toFixed(2)}`}
                  />
                  <Tooltip
                    formatter={(value: number) => [usd(value), '']}
                    labelFormatter={(label) => label}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.08)',
                    }}
                  />
                  <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="2 2" />
                  <Legend
                    wrapperStyle={{ paddingTop: 16, fontSize: 12 }}
                    formatter={(v) => <span className="text-slate-600">{v}</span>}
                  />
                  <Line type="monotone" dataKey="income" name="Income (top-ups)" stroke="#059669" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="outcome" name="Outcome (API cost)" stroke="#d97706" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="spentPlan" name="Spent (plan)" stroke="#64748b" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="profit" name="Profit" stroke="#312e81" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </SectionCard>
      ) : null}

      {!loading && data?.series && data.series.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">
          No data in the selected range.
        </div>
      ) : null}
    </div>
  );
}
