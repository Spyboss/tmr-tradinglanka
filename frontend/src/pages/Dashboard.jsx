import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Empty, Spin } from 'antd';
import { ArrowRightOutlined, ReloadOutlined, PlusOutlined, FileTextOutlined, ShoppingOutlined, WarningOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { getInventoryReportAnalytics } from '../services/inventoryService';

const money = value => `Rs. ${Number(value || 0).toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;

function Metric({ label, value, note, tone = 'blue' }) {
  const tones = { blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300', green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300', amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300', violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300' };
  return <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800"><p className="text-sm font-medium text-gray-500 dark:text-gray-400">{label}</p><p className="mt-3 text-3xl font-bold tracking-tight text-gray-950 dark:text-white">{value}</p><p className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}>{note}</p></article>;
}

export default function Dashboard() {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try { setAnalytics(await getInventoryReportAnalytics()); }
    catch (e) { console.error('Could not load dashboard analytics:', e); setError(true); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const monthly = analytics?.monthlyPerformance || {};
  const revenue = analytics?.revenueSeries || [];
  const modelRows = analytics?.salesByModelPerMonth?.rows || [];
  const alerts = analytics?.stockPenaltyAlerts || [];
  const maxRevenue = useMemo(() => Math.max(1, ...revenue.map(item => Number(item.revenue || 0))), [revenue]);

  return <main className="mx-auto max-w-[1500px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <header className="flex flex-col gap-5 rounded-3xl border border-blue-100 bg-gradient-to-r from-sky-50 via-white to-orange-50 p-6 dark:border-gray-700 dark:from-slate-800 dark:via-gray-800 dark:to-slate-800 sm:flex-row sm:items-center sm:justify-between sm:p-8">
      <div><p className="text-sm font-semibold text-blue-700 dark:text-blue-300">TMR Trading Lanka · Business overview</p><h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-950 dark:text-white sm:text-4xl">Drive more sales today</h1><p className="mt-2 max-w-xl text-sm text-gray-600 dark:text-gray-300">Track sales pace, revenue and stock health from one place.</p></div>
      <div className="flex flex-wrap gap-2"><Link to="/bills/new" className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"><PlusOutlined />Create bill</Link><Link to="/inventory/add" className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"><ShoppingOutlined />Add bike</Link><Button aria-label="Refresh dashboard" icon={<ReloadOutlined />} onClick={load} loading={loading} size="large" /></div>
    </header>

    {loading && <div className="flex min-h-64 items-center justify-center"><Spin size="large" /></div>}
    {!loading && error && <Alert type="error" showIcon message="Dashboard data could not be loaded" description="Your other pages are still available. Try refreshing the dashboard." action={<Button icon={<ReloadOutlined />} onClick={load}>Retry</Button>} />}
    {!loading && !error && analytics && <>
      <section aria-label="Key business metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Bikes sold this month" value={monthly.soldUnitsMTD || 0} note={`${monthly.unitTrendDirection === 'increasing' ? '↑' : monthly.unitTrendDirection === 'decreasing' ? '↓' : '–'} vs ${monthly.lastMonthSamePeriodUnits || 0} last month`} tone="blue" />
        <Metric label="Revenue this month" value={money(monthly.revenueMTD)} note={`${Math.abs(Number(monthly.revenueTrendPercent || 0) * 100).toFixed(1)}% vs last month`} tone="green" />
        <Metric label="Projected month-end sales" value={`${Math.round(monthly.projectedMonthEndUnits || 0)} bikes`} note={`Target: ${monthly.targetUnits || 25} bikes`} tone="violet" />
        <Metric label="90+ day stock" value={`${analytics.stockPenaltySummary?.totalUnits || 0} bikes`} note={`${analytics.stockPenaltySummary?.totalModels || 0} models · ${money(analytics.stockPenaltySummary?.totalValueAtRisk)} at risk`} tone="amber" />
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
        <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-gray-900 dark:text-white">Revenue overview</h2><p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Monthly sales revenue · last 6 months</p></div><Link className="text-sm font-semibold text-blue-700 hover:text-blue-800 dark:text-blue-300" to="/inventory/report">Full report <ArrowRightOutlined /></Link></div>
          {revenue.length ? <div className="grid h-56 grid-cols-6 items-end gap-3 border-b border-gray-200 pb-2 dark:border-gray-700" role="img" aria-label="Revenue by month bar chart">{revenue.map(item => <div key={item.monthKey} className="flex h-full flex-col items-center justify-end gap-2"><span className="max-w-full truncate text-[11px] text-gray-500 dark:text-gray-400" title={money(item.revenue)}>{money(item.revenue)}</span><div className="w-full rounded-t-md bg-blue-500 transition-[height] dark:bg-blue-400" style={{ height: `${Math.max(4, Number(item.revenue || 0) / maxRevenue * 68)}%` }} /><span className="text-xs text-gray-500 dark:text-gray-400">{item.label}</span></div>)}</div> : <Empty description="No revenue data for this period" />}
        </article>
        <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-gray-900 dark:text-white">Sales pace</h2><p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{monthly.monthLabel || 'This month'}</p></div><FileTextOutlined className="text-xl text-blue-600 dark:text-blue-300" /></div>
          <div className="text-4xl font-bold text-gray-950 dark:text-white">{monthly.soldUnitsMTD || 0}<span className="ml-2 text-base font-medium text-gray-500">bikes</span></div>
          <div className="mt-5 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700"><div className="h-full rounded-full bg-blue-600 dark:bg-blue-400" style={{ width: `${Math.min(100, Math.max(0, Number(monthly.soldUnitsMTD || 0) / Math.max(1, Number(monthly.targetUnits || 25)) * 100))}%` }} /></div>
          <div className="mt-2 flex justify-between text-xs text-gray-500 dark:text-gray-400"><span>Progress toward target</span><span>{monthly.targetUnits || 25} bikes</span></div>
          <p className="mt-5 rounded-xl bg-gray-50 p-3 text-sm text-gray-600 dark:bg-gray-700/60 dark:text-gray-300">Expected by today: <strong className="text-gray-900 dark:text-white">{Math.round(monthly.expectedUnitsByToday || 0)}</strong> · Projected month end: <strong className="text-gray-900 dark:text-white">{Math.round(monthly.projectedMonthEndUnits || 0)}</strong></p>
        </article>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-semibold text-gray-900 dark:text-white">Popular models</h2><p className="text-sm text-gray-500 dark:text-gray-400">Units sold in the current month</p></div><Link to="/inventory/report" className="text-sm font-semibold text-blue-700 dark:text-blue-300">View report <ArrowRightOutlined /></Link></div>{modelRows.length ? <div className="space-y-4">{modelRows.slice().sort((a,b) => (b.months?.[monthly.monthKey] || 0) - (a.months?.[monthly.monthKey] || 0)).slice(0,5).map((row,index) => { const count = row.months?.[monthly.monthKey] || 0; const peak = Math.max(1,...modelRows.map(item => item.months?.[monthly.monthKey] || 0)); return <div key={row.modelId || row.modelName} className="grid grid-cols-[1.3rem_minmax(0,1fr)_2rem] items-center gap-3"><span className="text-xs font-semibold text-gray-400">0{index+1}</span><div className="min-w-0"><div className="mb-1 flex justify-between gap-3 text-sm"><span className="truncate font-medium text-gray-800 dark:text-gray-200">{row.modelName}</span><span className="font-semibold text-gray-900 dark:text-white">{count}</span></div><div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700"><div className="h-1.5 rounded-full bg-orange-500" style={{width:`${count/peak*100}%`}} /></div></div><span className="text-xs text-gray-400">bikes</span></div>})}</div> : <Empty description="No model sales recorded" />}</article>
        <article className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-semibold text-gray-900 dark:text-white">Stock needing attention</h2><p className="text-sm text-gray-500 dark:text-gray-400">Available bikes held for 90+ days</p></div><WarningOutlined className="text-xl text-amber-500" /></div>{alerts.length ? <div className="space-y-2">{alerts.slice(0,4).map(row=><Link key={row.modelId || row.modelName} to="/inventory/report" className="flex items-center justify-between gap-3 rounded-xl bg-amber-50/70 p-3 hover:bg-amber-100 dark:bg-amber-950/20 dark:hover:bg-amber-950/40"><span className="min-w-0 truncate text-sm font-medium text-gray-800 dark:text-gray-200">{row.modelName}</span><span className="shrink-0 text-sm font-semibold text-amber-800 dark:text-amber-300">{row.agedUnits} aged</span></Link>)}</div> : <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">No available bikes have crossed the 90-day threshold.</div>}<Link to="/inventory/report" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-blue-700 dark:text-blue-300">Open inventory analytics <ArrowRightOutlined /></Link></article>
      </section>
    </>}
  </main>;
}
