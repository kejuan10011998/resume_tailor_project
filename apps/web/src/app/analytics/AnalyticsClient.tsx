'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { SubpageLayout } from '@/components/nav/SubpageLayout';
import { SectionCard } from '@/components/ui/SectionCard';
import { StatCard } from '@/components/ui/StatCard';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { BarChart3, Wallet } from 'lucide-react';

type DailyRow = {
  date: string;
  parsedJds: number;
  tailoredResumes: number;
  jdParseSpentUsd: number;
  tailorSpentUsd: number;
  subscriptionSpentUsd?: number;
};

type SubscriptionEventRow = {
  at: string;
  action: string;
  metadata: unknown;
};

type AnalyticsResponse = {
  daily: DailyRow[];
  totals: {
    parsedJds: number;
    tailoredResumes: number;
    jdParseSpentUsd: number;
    tailorSpentUsd: number;
    subscriptionSpentUsd?: number;
  };
  subscriptionEvents?: SubscriptionEventRow[];
};

type Props = {
  apiUrl: string;
  accessToken: string | null;
  userName: string;
};

export default function AnalyticsClient({ apiUrl, accessToken, userName }: Props) {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const res = await fetch(
        `${apiUrl}/api/usage/analytics?days=${days}`,
        { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' }
      );
      if (res.ok) {
        const json = (await res.json()) as AnalyticsResponse;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, apiUrl, days]);

  useEffect(() => {
    void load();
  }, [load]);

  const chartData =
    data?.daily.map((row) => ({
      ...row,
      jdParseSpentUsd: row.jdParseSpentUsd ?? 0,
      tailorSpentUsd: row.tailorSpentUsd ?? 0,
      subscriptionSpentUsd: row.subscriptionSpentUsd ?? 0,
      dateLabel: new Date(row.date).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      }),
    })) ?? [];

  const fmtUsd = (n: number) =>
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(n);

  return (
    <SubpageLayout maxWidth="full">
      <NavPageHeader
        title="Analytics"
        subtitle="Activity and wallet spend (JD parse vs tailoring) over time"
        userName={userName}
        backHref="/dashboard"
        backLabel="Dashboard"
      />

      <SectionCard
        title="Reporting period"
        description="Choose a window for totals and the chart below."
        action={
          <SegmentedControl
            value={String(days) as '7' | '14' | '30' | '90'}
            onChange={(v) => setDays(Number(v) as 7 | 14 | 30 | 90)}
            options={[
              { value: '7', label: '7d' },
              { value: '14', label: '14d' },
              { value: '30', label: '30d' },
              { value: '90', label: '90d' },
            ]}
            size="sm"
          />
        }
      >
        <p className="text-sm text-slate-600">
          Showing <span className="font-semibold text-slate-900">last {days} days</span> of activity.
        </p>
      </SectionCard>

      {loading ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-12 text-center text-sm font-medium text-slate-500 shadow-sm">
          Loading analytics…
        </div>
      ) : !data ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-12 text-center text-sm font-medium text-slate-500 shadow-sm">
          Could not load analytics.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <StatCard
              label="Job descriptions parsed"
              value={data.totals.parsedJds}
              hint="Total in selected period"
            />
            <StatCard
              label="Tailored resumes"
              value={data.totals.tailoredResumes}
              hint="Total in selected period"
              tone="success"
            />
            <StatCard
              label="JD parse spend"
              value={fmtUsd(data.totals.jdParseSpentUsd ?? 0)}
              hint="Wallet debits in selected period"
            />
            <StatCard
              label="Tailoring spend"
              value={fmtUsd(data.totals.tailorSpentUsd ?? 0)}
              hint="Wallet debits in selected period"
              tone="success"
            />
            <StatCard
              label="Plan renewals"
              value={fmtUsd(data.totals.subscriptionSpentUsd ?? 0)}
              hint="Auto subscription charges in selected period"
            />
          </div>

          <SectionCard
            title={
              <span className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-indigo-500" />
                Daily breakdown
              </span>
            }
            description="JDs parsed and tailored resumes per day (counts)"
          >
            <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-4">
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartData}
                  margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#e2e8f0"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="dateLabel"
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                    }}
                    labelStyle={{ color: '#334155' }}
                    labelFormatter={(label, payload) =>
                      payload?.[0]?.payload?.date
                        ? new Date(payload[0].payload.date).toLocaleDateString(
                            undefined,
                            { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
                          )
                        : label
                    }
                  />
                  <Legend
                    wrapperStyle={{ fontSize: 12 }}
                    formatter={(value) => (
                      <span className="text-slate-600">{value}</span>
                    )}
                  />
                  <Line
                    type="monotone"
                    dataKey="parsedJds"
                    name="JDs parsed"
                    stroke="#6366f1"
                    strokeWidth={2}
                    dot={{ fill: '#fff', stroke: '#6366f1', strokeWidth: 2, r: 4 }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="tailoredResumes"
                    name="Tailored resumes"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={{ fill: '#10b981', r: 4 }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            </div>
          </SectionCard>

          <SectionCard
            title={
              <span className="flex items-center gap-2">
                <Wallet className="h-5 w-5 text-amber-500" />
                Daily wallet spend
              </span>
            }
            description="Actual balance debits from your ledger: JD parsing vs resume tailoring (USD)"
          >
            <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-4">
              <div className="h-[340px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e2e8f0"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="dateLabel"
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
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                      }}
                      labelStyle={{ color: '#334155' }}
                      formatter={(value: number | string, name: string) => [
                        fmtUsd(Number(value)),
                        name,
                      ]}
                      labelFormatter={(_, payload) =>
                        payload?.[0]?.payload?.date
                          ? new Date(payload[0].payload.date).toLocaleDateString(undefined, {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : ''
                      }
                    />
                    <Legend
                      wrapperStyle={{ fontSize: 12 }}
                      formatter={(value) => (
                        <span className="text-slate-600">{value}</span>
                      )}
                    />
                    <Bar
                      dataKey="jdParseSpentUsd"
                      name="JD parse"
                      stackId="spend"
                      fill="#6366f1"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="tailorSpentUsd"
                      name="Tailoring"
                      stackId="spend"
                      fill="#10b981"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="subscriptionSpentUsd"
                      name="Plan renewal"
                      stackId="spend"
                      fill="#a855f7"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </SectionCard>

          {data.subscriptionEvents && data.subscriptionEvents.length > 0 ? (
            <SectionCard
              title="Subscription activity"
              description="Automatic renewals and failed renewal attempts (from your account log)"
            >
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full min-w-[480px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                      <th className="px-3 py-2 font-medium">Time</th>
                      <th className="px-3 py-2 font-medium">Event</th>
                      <th className="px-3 py-2 font-medium">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.subscriptionEvents.map((ev, i) => (
                      <tr key={`${ev.at}-${i}`} className="border-b border-slate-100">
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                          {new Date(ev.at).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-slate-800">
                          {ev.action === 'SUBSCRIPTION_RENEWED'
                            ? 'Renewed'
                            : ev.action === 'SUBSCRIPTION_RENEWAL_FAILED'
                              ? 'Renewal failed'
                              : ev.action}
                        </td>
                        <td className="max-w-md truncate px-3 py-2 text-slate-500" title={JSON.stringify(ev.metadata ?? {})}>
                          {typeof ev.metadata === 'object' && ev.metadata != null
                            ? JSON.stringify(ev.metadata)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          ) : null}
        </>
      )}

      <p className="text-center text-sm text-slate-500">
        <Link href="/dashboard" className="text-indigo-600 hover:underline">
          Back to Dashboard
        </Link>
        {' · '}
        <Link href="/generate" className="text-indigo-600 hover:underline">
          Generate resumes
        </Link>
      </p>
    </SubpageLayout>
  );
}
