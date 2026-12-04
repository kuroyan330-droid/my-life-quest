"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";

/* =========================================================
   型定義
========================================================= */

type Params = {
  visitsPerDay: number; // 1日の来院数（延べ）
  workDays: number; // 月の診療日数
  insuranceUnit: number; // 保険診療 平均単価（円/人）
  insuranceVarRate: number; // 保険診療の変動費率（%）
  selfPayRate: number; // 自費移行率（%）
  selfPayUnit: number; // 自費平均単価（円/件）
  selfPayRepeat: number; // 自費リピート率（%）
  selfPayCostRate: number; // 自費原価率（%）
  rent: number; // 家賃（円/月）
  labor: number; // 人件費（円/月）
  otherFixed: number; // その他固定費（円/月）
  doctorPay: number; // 院長報酬（円/月）
  loanRepay: number; // 借入返済（円/月）
  initialInvest: number; // 初期投資（自己資金負担分・円）
  rampMonths: number; // 患者数が目標に達するまでの月数
  startRatio: number; // 開業1ヶ月目の達成率（%）
  targetProfit: number; // 目標月間利益（円）
};

type MonthResult = {
  visits: number;
  insRev: number;
  selfCount: number;
  selfRev: number;
  revenue: number;
  insVar: number;
  selfVar: number;
  varCost: number;
  fixed: number;
  profit: number;
};

type TimelineRow = {
  month: number;
  ratio: number;
  profit: number;
  revenue: number;
  cumulative: number;
};

type Snapshot = {
  label: string;
  profit: number;
  revenue: number;
  beVisitsPerDay: number;
  payback: number | null;
  breakEvenMonth: number | null;
};

type Tab = "result" | "inputs" | "analysis";

/* =========================================================
   初期値・プリセット
========================================================= */

const STORAGE_KEY = "clinic-simulator-params-v1";

const DEFAULT_PARAMS: Params = {
  visitsPerDay: 20,
  workDays: 22,
  insuranceUnit: 5000,
  insuranceVarRate: 8,
  selfPayRate: 20,
  selfPayUnit: 15000,
  selfPayRepeat: 30,
  selfPayCostRate: 25,
  rent: 400000,
  labor: 1200000,
  otherFixed: 300000,
  doctorPay: 800000,
  loanRepay: 400000,
  initialInvest: 10000000,
  rampMonths: 12,
  startRatio: 30,
  targetProfit: 500000,
};

const PRESETS: { name: string; desc: string; params: Params }[] = [
  {
    name: "保守的",
    desc: "自費が伸びにくい・立ち上がりゆっくり",
    params: {
      ...DEFAULT_PARAMS,
      visitsPerDay: 14,
      selfPayRate: 10,
      selfPayUnit: 10000,
      selfPayRepeat: 15,
      rampMonths: 18,
      startRatio: 20,
    },
  },
  { name: "標準", desc: "初期設定", params: { ...DEFAULT_PARAMS } },
  {
    name: "自費強化型",
    desc: "栄養療法・カウンセリング等の自費メニューが定着",
    params: {
      ...DEFAULT_PARAMS,
      visitsPerDay: 18,
      selfPayRate: 40,
      selfPayUnit: 20000,
      selfPayRepeat: 50,
      selfPayCostRate: 22,
      labor: 1500000,
      rampMonths: 10,
    },
  },
  {
    name: "自費中心（小規模）",
    desc: "保険は絞り、予約制の自費中心で少人数運営",
    params: {
      ...DEFAULT_PARAMS,
      visitsPerDay: 10,
      insuranceUnit: 4500,
      selfPayRate: 60,
      selfPayUnit: 25000,
      selfPayRepeat: 60,
      selfPayCostRate: 20,
      rent: 300000,
      labor: 600000,
      otherFixed: 250000,
      rampMonths: 14,
    },
  },
];

/* =========================================================
   計算ロジック
========================================================= */

function calcMonth(p: Params, visitsPerDay: number, ratio = 1): MonthResult {
  const visits = visitsPerDay * p.workDays * ratio;
  const insRev = visits * p.insuranceUnit;
  const selfCount = visits * (p.selfPayRate / 100);
  const selfRev = selfCount * p.selfPayUnit * (1 + p.selfPayRepeat / 100);
  const revenue = insRev + selfRev;
  const insVar = insRev * (p.insuranceVarRate / 100);
  const selfVar = selfRev * (p.selfPayCostRate / 100);
  const varCost = insVar + selfVar;
  const fixed = p.rent + p.labor + p.otherFixed + p.doctorPay + p.loanRepay;
  const profit = revenue - varCost - fixed;
  return { visits, insRev, selfCount, selfRev, revenue, insVar, selfVar, varCost, fixed, profit };
}

// 来院1人あたり限界利益（売上 − 変動費）
function contributionPerVisit(p: Params): number {
  const ins = p.insuranceUnit * (1 - p.insuranceVarRate / 100);
  const self =
    (p.selfPayRate / 100) * p.selfPayUnit * (1 + p.selfPayRepeat / 100) * (1 - p.selfPayCostRate / 100);
  return ins + self;
}

function fixedTotal(p: Params): number {
  return p.rent + p.labor + p.otherFixed + p.doctorPay + p.loanRepay;
}

// 損益分岐点（1日あたり来院数）
function breakEvenVisitsPerDay(p: Params): number {
  const cm = contributionPerVisit(p);
  if (cm <= 0) return Infinity;
  return fixedTotal(p) / cm / p.workDays;
}

// 立ち上がりを考慮した月次達成率
function rampRatio(p: Params, month: number): number {
  const start = p.startRatio / 100;
  if (p.rampMonths <= 1) return 1;
  if (month >= p.rampMonths) return 1;
  return start + (1 - start) * ((month - 1) / (p.rampMonths - 1));
}

function buildTimeline(p: Params, months = 36) {
  const rows: TimelineRow[] = [];
  let cum = -p.initialInvest;
  for (let m = 1; m <= months; m++) {
    const ratio = rampRatio(p, m);
    const r = calcMonth(p, p.visitsPerDay, ratio);
    cum += r.profit;
    rows.push({ month: m, ratio, profit: r.profit, revenue: r.revenue, cumulative: cum });
  }
  const payback = rows.find((r) => r.cumulative >= 0)?.month ?? null;
  const breakEvenMonth = rows.find((r) => r.profit >= 0)?.month ?? null;
  return { rows, payback, breakEvenMonth };
}

// 保存データを安全な形に整える
function paramsFromStorage(raw: string): Params {
  const parsed = JSON.parse(raw) as Record<string, unknown> | null;
  const next: Params = { ...DEFAULT_PARAMS };
  if (!parsed || typeof parsed !== "object") return next;
  (Object.keys(DEFAULT_PARAMS) as (keyof Params)[]).forEach((key) => {
    const value = parsed[key];
    if (typeof value === "number" && Number.isFinite(value)) next[key] = value;
  });
  return next;
}

/* =========================================================
   フォーマット
========================================================= */

const nf = (n: number, digits = 0) =>
  n.toLocaleString("ja-JP", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const yen = (n: number) => `${nf(Math.round(n))}円`;
const man = (n: number) =>
  `${(n / 10000).toLocaleString("ja-JP", { maximumFractionDigits: Math.abs(n) >= 1000000 ? 0 : 1 })}万円`;
const signedMan = (n: number) => `${n >= 0 ? "+" : ""}${man(n)}`;

function niceStep(raw: number): number {
  if (raw <= 0 || !isFinite(raw)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

function niceTicks(min: number, max: number, count = 5): number[] {
  const step = niceStep((max - min) / count);
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.001; v += step) ticks.push(v);
  return ticks;
}

/* =========================================================
   共通UI部品
========================================================= */

const ICON_PATHS = {
  result: "M4 19V5M4 19h16M8 15v-4M12 15V8M16 15v-6",
  inputs: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5",
  analysis: "M4 18l5-6 4 4 7-9M15 7h5v5",
  left: "M15 5l-7 7 7 7",
  chevron: "M9 5l7 7-7 7",
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
};

function Icon({ name, className = "h-6 w-6" }: { name: keyof typeof ICON_PATHS; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 ${className}`}>
      {children}
    </section>
  );
}

function Stat({
  label,
  value,
  sub,
  tone = "",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className={`mt-1 break-words text-xl font-black ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-slate-400">{sub}</p>}
    </div>
  );
}

function ProgressBar({ value, max, color = "bg-emerald-500" }: { value: number; max: number; color?: string }) {
  const percent = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-slate-200">
      <div className={`h-full rounded-full transition-all duration-300 ${color}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

// スライダー＋微調整ボタン（スマホで細かい値を合わせやすくする）
function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
  hint?: string;
}) {
  const clampValue = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-bold">{label}</span>
        <span className="shrink-0 text-base font-black text-emerald-700">{format(value)}</span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          aria-label={`${label}を減らす`}
          onClick={() => onChange(clampValue(value - step))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white ring-1 ring-black/10 active:bg-slate-200"
        >
          <Icon name="minus" className="h-4 w-4" />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          className="h-8 w-full min-w-0 accent-emerald-600"
        />
        <button
          type="button"
          aria-label={`${label}を増やす`}
          onClick={() => onChange(clampValue(value + step))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white ring-1 ring-black/10 active:bg-slate-200"
        >
          <Icon name="plus" className="h-4 w-4" />
        </button>
      </div>
      {hint && <p className="mt-1 text-[11px] leading-snug text-slate-500">{hint}</p>}
    </div>
  );
}

// 見出しをタップして開閉する入力グループ
function Group({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Card className="!p-0">
      <details open={defaultOpen} className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between p-5 [&::-webkit-details-marker]:hidden">
          <span className="text-sm font-black">{title}</span>
          <Icon
            name="chevron"
            className="h-5 w-5 text-slate-400 transition-transform group-open:rotate-90"
          />
        </summary>
        <div className="space-y-3 px-4 pb-5">{children}</div>
      </details>
    </Card>
  );
}

/* =========================================================
   グラフ1：損益分岐点チャート
========================================================= */

function BreakEvenChart({ p }: { p: Params }) {
  const W = 360;
  const H = 300;
  const ml = 52;
  const mr = 14;
  const mt = 18;
  const mb = 40;

  const fixed = fixedTotal(p);
  const cm = contributionPerVisit(p);
  const be = breakEvenVisitsPerDay(p);

  let maxX = Math.max(40, p.visitsPerDay * 1.5);
  if (isFinite(be)) maxX = Math.max(maxX, be * 1.4);
  maxX = Math.min(200, Math.ceil(maxX / 10) * 10);

  const rev = (x: number) => calcMonth(p, x).revenue;
  const cost = (x: number) => {
    const r = calcMonth(p, x);
    return r.varCost + r.fixed;
  };

  const yMaxRaw = Math.max(rev(maxX), cost(maxX), cost(0)) * 1.05;
  const yTicks = niceTicks(0, yMaxRaw, 4);
  const yMax = yTicks[yTicks.length - 1] || 1;

  const xs = (x: number) => ml + (x / maxX) * (W - ml - mr);
  const ys = (y: number) => H - mb - (y / yMax) * (H - mt - mb);

  const xStep = niceStep(maxX / 5);
  const xTicks: number[] = [];
  for (let v = 0; v <= maxX; v += xStep) xTicks.push(v);

  const beInRange = isFinite(be) && be <= maxX;

  let lossPoly = "";
  let profitPoly = "";
  if (beInRange) {
    const yBe = rev(be);
    lossPoly = `${xs(0)},${ys(0)} ${xs(be)},${ys(yBe)} ${xs(0)},${ys(cost(0))}`;
    profitPoly = `${xs(be)},${ys(yBe)} ${xs(maxX)},${ys(rev(maxX))} ${xs(maxX)},${ys(cost(maxX))}`;
  } else {
    lossPoly = `${xs(0)},${ys(0)} ${xs(maxX)},${ys(rev(maxX))} ${xs(maxX)},${ys(cost(maxX))} ${xs(0)},${ys(cost(0))}`;
  }

  const rightSide = p.visitsPerDay > maxX * 0.7;
  const beRight = beInRange && be > maxX * 0.6;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="損益分岐点チャート">
      {yTicks.map((t) => (
        <g key={`y${t}`}>
          <line x1={ml} x2={W - mr} y1={ys(t)} y2={ys(t)} stroke="#e2e8f0" />
          <text x={ml - 6} y={ys(t) + 4} textAnchor="end" fontSize="10" fill="#64748b">
            {nf(t / 10000)}万
          </text>
        </g>
      ))}
      {xTicks.map((t) => (
        <g key={`x${t}`}>
          <line x1={xs(t)} x2={xs(t)} y1={mt} y2={H - mb} stroke="#f1f5f9" />
          <text x={xs(t)} y={H - mb + 15} textAnchor="middle" fontSize="10" fill="#64748b">
            {t}
          </text>
        </g>
      ))}
      <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="#334155">
        1日の来院数（人）
      </text>

      <polygon points={lossPoly} fill="rgba(239,68,68,0.12)" />
      {profitPoly && <polygon points={profitPoly} fill="rgba(16,185,129,0.15)" />}

      <line x1={xs(0)} x2={xs(maxX)} y1={ys(fixed)} y2={ys(fixed)} stroke="#94a3b8" strokeDasharray="5 4" />

      <line x1={xs(0)} y1={ys(cost(0))} x2={xs(maxX)} y2={ys(cost(maxX))} stroke="#ef4444" strokeWidth="2.5" />
      <line x1={xs(0)} y1={ys(rev(0))} x2={xs(maxX)} y2={ys(rev(maxX))} stroke="#059669" strokeWidth="2.5" />

      {beInRange && (
        <g>
          <line x1={xs(be)} x2={xs(be)} y1={mt} y2={H - mb} stroke="#f59e0b" strokeDasharray="4 4" strokeWidth="1.5" />
          <circle cx={xs(be)} cy={ys(rev(be))} r="5.5" fill="#f59e0b" stroke="#fff" strokeWidth="2" />
          <text
            x={xs(be) + (beRight ? -6 : 6)}
            y={mt + 10}
            textAnchor={beRight ? "end" : "start"}
            fontSize="11"
            fontWeight="700"
            fill="#b45309"
          >
            分岐点 {nf(be, 1)}人/日
          </text>
        </g>
      )}

      <line x1={xs(p.visitsPerDay)} x2={xs(p.visitsPerDay)} y1={mt} y2={H - mb} stroke="#2563eb" strokeWidth="1.5" />
      <circle cx={xs(p.visitsPerDay)} cy={ys(rev(p.visitsPerDay))} r="4.5" fill="#059669" stroke="#fff" strokeWidth="2" />
      <circle cx={xs(p.visitsPerDay)} cy={ys(cost(p.visitsPerDay))} r="4.5" fill="#ef4444" stroke="#fff" strokeWidth="2" />
      <text
        x={xs(p.visitsPerDay) + (rightSide ? -6 : 6)}
        y={H - mb - 8}
        textAnchor={rightSide ? "end" : "start"}
        fontSize="11"
        fontWeight="700"
        fill="#1d4ed8"
      >
        現在 {p.visitsPerDay}人/日
      </text>

      {cm <= 0 && (
        <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="12" fill="#b91c1c" fontWeight="700">
          限界利益がマイナスのため黒字化しません
        </text>
      )}
    </svg>
  );
}

/* =========================================================
   グラフ2：累積キャッシュ推移（36ヶ月）
========================================================= */

function CumulativeChart({
  rows,
  initialInvest,
  payback,
  breakEvenMonth,
}: {
  rows: TimelineRow[];
  initialInvest: number;
  payback: number | null;
  breakEvenMonth: number | null;
}) {
  const W = 360;
  const H = 280;
  const ml = 52;
  const mr = 14;
  const mt = 18;
  const mb = 38;
  const months = rows.length;

  const values = [-initialInvest, ...rows.map((r) => r.cumulative), ...rows.map((r) => r.profit), 0];
  const vMin = Math.min(...values);
  const vMax = Math.max(...values);
  const yTicks = niceTicks(Math.min(vMin, 0), Math.max(vMax, 0), 4);
  const yLo = yTicks[0];
  const yHi = yTicks[yTicks.length - 1] || 1;

  const xs = (m: number) => ml + (m / months) * (W - ml - mr);
  const ys = (v: number) => H - mb - ((v - yLo) / (yHi - yLo || 1)) * (H - mt - mb);

  const cumPath = [`M ${xs(0)} ${ys(-initialInvest)}`, ...rows.map((r) => `L ${xs(r.month)} ${ys(r.cumulative)}`)].join(" ");
  const barW = Math.max(2, ((W - ml - mr) / months) * 0.55);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="累積キャッシュ推移">
      {yTicks.map((t) => (
        <g key={`y${t}`}>
          <line
            x1={ml}
            x2={W - mr}
            y1={ys(t)}
            y2={ys(t)}
            stroke={t === 0 ? "#64748b" : "#e2e8f0"}
            strokeWidth={t === 0 ? 1.5 : 1}
          />
          <text x={ml - 6} y={ys(t) + 4} textAnchor="end" fontSize="10" fill="#64748b">
            {nf(t / 10000)}万
          </text>
        </g>
      ))}
      {[0, 12, 24, 36].map((m) => (
        <text key={`x${m}`} x={xs(m)} y={H - mb + 15} textAnchor="middle" fontSize="10" fill="#64748b">
          {m}
        </text>
      ))}
      <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="#334155">
        開業からの月数
      </text>

      {rows.map((r) => {
        const y0 = ys(0);
        const y1 = ys(r.profit);
        return (
          <rect
            key={r.month}
            x={xs(r.month) - barW / 2}
            y={Math.min(y0, y1)}
            width={barW}
            height={Math.abs(y1 - y0)}
            fill={r.profit >= 0 ? "rgba(16,185,129,0.55)" : "rgba(239,68,68,0.5)"}
          />
        );
      })}

      <path d={cumPath} fill="none" stroke="#2563eb" strokeWidth="2.5" />

      {breakEvenMonth && (
        <g>
          <line x1={xs(breakEvenMonth)} x2={xs(breakEvenMonth)} y1={mt} y2={H - mb} stroke="#f59e0b" strokeDasharray="4 4" />
          <text
            x={xs(breakEvenMonth) + (breakEvenMonth > 20 ? -4 : 4)}
            y={mt + 10}
            textAnchor={breakEvenMonth > 20 ? "end" : "start"}
            fontSize="10"
            fontWeight="700"
            fill="#b45309"
          >
            月次黒字化 {breakEvenMonth}ヶ月目
          </text>
        </g>
      )}
      {payback && (
        <g>
          <circle cx={xs(payback)} cy={ys(rows[payback - 1].cumulative)} r="5.5" fill="#2563eb" stroke="#fff" strokeWidth="2" />
          <text
            x={xs(payback) + (payback > 20 ? -8 : 8)}
            y={ys(rows[payback - 1].cumulative) - 10}
            textAnchor={payback > 20 ? "end" : "start"}
            fontSize="10"
            fontWeight="700"
            fill="#1d4ed8"
          >
            投資回収 {payback}ヶ月目
          </text>
        </g>
      )}
    </svg>
  );
}

function Legend({ items }: { items: { color: string; label: string; dashed?: boolean; box?: boolean }[] }) {
  return (
    <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          {item.box ? (
            <span className="h-2.5 w-6 shrink-0 rounded-sm" style={{ background: item.color }} />
          ) : (
            <span
              className="w-6 shrink-0 border-t-[3px]"
              style={{ borderColor: item.color, borderTopStyle: item.dashed ? "dashed" : "solid" }}
            />
          )}
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/* =========================================================
   ヒートマップ：来院数 × 自費移行率
========================================================= */

function Heatmap({ p }: { p: Params }) {
  const visitsList = [8, 12, 16, 20, 30, 40];
  const rateList = [0, 10, 20, 30, 40, 60];

  const grid = rateList.map((rate) =>
    visitsList.map((v) => calcMonth({ ...p, selfPayRate: rate }, v).profit)
  );
  const maxAbs = Math.max(1, ...grid.flat().map((v) => Math.abs(v)));

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[340px] border-collapse text-xs">
          <thead>
            <tr>
              <th className="p-1.5 text-[10px] font-bold text-slate-500">自費率＼来院/日</th>
              {visitsList.map((v) => (
                <th key={v} className="bg-slate-100 p-1.5 font-bold text-slate-600">
                  {v}人
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rateList.map((rate, i) => (
              <tr key={rate}>
                <th className="bg-slate-100 p-1.5 font-bold text-slate-600">{rate}%</th>
                {grid[i].map((val, j) => {
                  const a = Math.min(0.85, 0.12 + (Math.abs(val) / maxAbs) * 0.73);
                  const bg = val >= 0 ? `rgba(16,185,129,${a})` : `rgba(239,68,68,${a})`;
                  return (
                    <td
                      key={j}
                      className="border border-white p-2 text-center font-bold text-slate-900"
                      style={{ background: bg }}
                    >
                      {nf(val / 10000)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-slate-500">
        単位：万円／月（返済・院長報酬後の利益）。他の条件は現在の入力値を使っています。
      </p>
    </div>
  );
}

/* =========================================================
   メイン画面
========================================================= */

export default function SimulatorPage() {
  const [p, setP] = useState<Params>(DEFAULT_PARAMS);
  const [loaded, setLoaded] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [tab, setTab] = useState<Tab>("result");
  const [toast, setToast] = useState("");

  // 保存データの読み込み
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setP(paramsFromStorage(raw));
    } catch {
      // 読み込み失敗時は初期値のまま
    }
    setLoaded(true);
  }, []);

  // 保存
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      // 保存失敗は無視
    }
  }, [p, loaded]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const set = <K extends keyof Params>(key: K, value: Params[K]) =>
    setP((prev) => ({ ...prev, [key]: value }));

  const steady = useMemo(() => calcMonth(p, p.visitsPerDay), [p]);
  const cm = useMemo(() => contributionPerVisit(p), [p]);
  const be = useMemo(() => breakEvenVisitsPerDay(p), [p]);
  const fixed = useMemo(() => fixedTotal(p), [p]);
  const timeline = useMemo(() => buildTimeline(p, 36), [p]);

  const beRevenue = isFinite(be) ? calcMonth(p, be).revenue : Infinity;
  const marginOfSafety =
    steady.revenue > 0 && isFinite(beRevenue) ? (steady.revenue - beRevenue) / steady.revenue : null;
  const selfShare = steady.revenue > 0 ? steady.selfRev / steady.revenue : 0;
  const requiredVisits = cm > 0 ? (fixed + p.targetProfit) / cm / p.workDays : Infinity;
  const profitable = steady.profit >= 0;

  const whatIfs = useMemo(() => {
    const base = steady.profit;
    const items = [
      { label: "1日の来院数 +5人", profit: calcMonth(p, p.visitsPerDay + 5).profit },
      { label: "自費移行率 +5pt", profit: calcMonth({ ...p, selfPayRate: p.selfPayRate + 5 }, p.visitsPerDay).profit },
      { label: "自費平均単価 +5,000円", profit: calcMonth({ ...p, selfPayUnit: p.selfPayUnit + 5000 }, p.visitsPerDay).profit },
      { label: "自費リピート率 +10pt", profit: calcMonth({ ...p, selfPayRepeat: p.selfPayRepeat + 10 }, p.visitsPerDay).profit },
      { label: "人件費 −20万円", profit: calcMonth({ ...p, labor: Math.max(0, p.labor - 200000) }, p.visitsPerDay).profit },
      { label: "家賃 −10万円", profit: calcMonth({ ...p, rent: Math.max(0, p.rent - 100000) }, p.visitsPerDay).profit },
    ];
    return items.map((i) => ({ ...i, diff: i.profit - base })).sort((a, b) => b.diff - a.diff);
  }, [p, steady.profit]);

  const saveSnapshot = () => {
    setSnapshot({
      label: `保存時（${p.visitsPerDay}人/日・自費${p.selfPayRate}%・単価${nf(p.selfPayUnit)}円）`,
      profit: steady.profit,
      revenue: steady.revenue,
      beVisitsPerDay: be,
      payback: timeline.payback,
      breakEvenMonth: timeline.breakEvenMonth,
    });
    setToast("現在の条件を比較用に保存しました。");
  };

  const downloadCsv = () => {
    const lines: string[] = [];
    lines.push("統合医療クリニック 収支シミュレーション");
    lines.push("");
    lines.push("【前提条件】");
    lines.push(`1日の来院数,${p.visitsPerDay}`);
    lines.push(`月の診療日数,${p.workDays}`);
    lines.push(`保険診療 平均単価,${p.insuranceUnit}`);
    lines.push(`保険診療 変動費率(%),${p.insuranceVarRate}`);
    lines.push(`自費移行率(%),${p.selfPayRate}`);
    lines.push(`自費平均単価,${p.selfPayUnit}`);
    lines.push(`自費リピート率(%),${p.selfPayRepeat}`);
    lines.push(`自費原価率(%),${p.selfPayCostRate}`);
    lines.push(`家賃,${p.rent}`);
    lines.push(`人件費,${p.labor}`);
    lines.push(`その他固定費,${p.otherFixed}`);
    lines.push(`院長報酬,${p.doctorPay}`);
    lines.push(`借入返済(月),${p.loanRepay}`);
    lines.push(`初期投資(自己資金),${p.initialInvest}`);
    lines.push(`立ち上がり月数,${p.rampMonths}`);
    lines.push(`開業1ヶ月目の達成率(%),${p.startRatio}`);
    lines.push("");
    lines.push("【定常月の結果】");
    lines.push(`月間売上,${Math.round(steady.revenue)}`);
    lines.push(`保険売上,${Math.round(steady.insRev)}`);
    lines.push(`自費売上,${Math.round(steady.selfRev)}`);
    lines.push(`変動費,${Math.round(steady.varCost)}`);
    lines.push(`固定費合計,${Math.round(steady.fixed)}`);
    lines.push(`月間利益,${Math.round(steady.profit)}`);
    lines.push(`損益分岐点(人/日),${isFinite(be) ? be.toFixed(1) : "到達不可"}`);
    lines.push("");
    lines.push("【月次推移】");
    lines.push("月,達成率(%),売上,月次利益,累積キャッシュ");
    timeline.rows.forEach((r) => {
      lines.push(
        `${r.month},${Math.round(r.ratio * 100)},${Math.round(r.revenue)},${Math.round(r.profit)},${Math.round(r.cumulative)}`
      );
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "clinic-simulation.csv";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const breakdown = [
    { label: "保険診療売上", value: steady.insRev, color: "bg-teal-600", sign: "+" },
    { label: "自費診療売上", value: steady.selfRev, color: "bg-teal-400", sign: "+" },
    { label: "変動費（薬剤・材料・原価）", value: steady.varCost, color: "bg-orange-500", sign: "−" },
    { label: "人件費", value: p.labor, color: "bg-red-500", sign: "−" },
    { label: "家賃", value: p.rent, color: "bg-red-400", sign: "−" },
    { label: "その他固定費", value: p.otherFixed, color: "bg-orange-400", sign: "−" },
    { label: "院長報酬", value: p.doctorPay, color: "bg-violet-400", sign: "−" },
    { label: "借入返済", value: p.loanRepay, color: "bg-slate-400", sign: "−" },
  ];
  const breakdownMax = Math.max(1, steady.revenue, steady.varCost + fixed);

  const tabs: { key: Tab; label: string }[] = [
    { key: "result", label: "結果" },
    { key: "inputs", label: "条件入力" },
    { key: "analysis", label: "分析" },
  ];

  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900">
      {/* ---------- ヘッダー（常に結果の要約を表示） ---------- */}
      <header className="sticky top-0 z-20 bg-slate-950 text-white">
        <div className="mx-auto max-w-lg px-4 pb-3 pt-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold tracking-widest text-slate-400">CLINIC SIMULATOR</p>
              <h1 className="text-sm font-black">収支・損益分岐点シミュレーター</h1>
            </div>
            <Link href="/" className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-xs font-bold">
              ← ホーム
            </Link>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-3">
            <div>
              <p className="text-[10px] text-slate-400">月間利益</p>
              <p className={`text-base font-black ${profitable ? "text-emerald-400" : "text-red-400"}`}>
                {signedMan(steady.profit)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">月間売上</p>
              <p className="text-base font-black">{man(steady.revenue)}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-400">損益分岐点</p>
              <p className="text-base font-black text-amber-400">
                {isFinite(be) ? `${nf(be, 1)}人/日` : "到達不可"}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-4 px-4 pb-28 pt-4">
        {/* ====================== 結果 ====================== */}
        {tab === "result" && (
          <>
            <section
              className={`rounded-2xl p-4 text-sm leading-relaxed ring-1 ${
                profitable
                  ? "bg-emerald-50 text-emerald-900 ring-emerald-200"
                  : "bg-red-50 text-red-900 ring-red-200"
              }`}
            >
              {profitable ? (
                <>
                  現在の設定では <b>月間 {man(steady.profit)} の黒字</b> です。損益分岐点（
                  {isFinite(be) ? `${nf(be, 1)}人/日` : "—"}）に対して
                  {marginOfSafety !== null ? `安全余裕率は ${nf(marginOfSafety * 100, 0)}%` : ""} です。
                </>
              ) : (
                <>
                  現在の設定では <b>月間 {man(Math.abs(steady.profit))} の赤字</b> です。
                  {isFinite(be)
                    ? `黒字化には1日 ${nf(be, 1)}人（あと ${nf(Math.max(0, be - p.visitsPerDay), 1)}人）が必要です。`
                    : "限界利益がマイナスのため、単価・原価率の見直しが必要です。"}
                </>
              )}
            </section>

            <button
              type="button"
              onClick={() => {
                setTab("inputs");
                window.scrollTo({ top: 0 });
              }}
              className="w-full rounded-full bg-slate-900 p-4 font-black text-white"
            >
              条件を変えてみる
            </button>

            <div className="grid grid-cols-2 gap-3">
              <Stat
                label="月間売上"
                value={man(steady.revenue)}
                sub={`保険 ${man(steady.insRev)} / 自費 ${man(steady.selfRev)}`}
              />
              <Stat
                label="月間利益（定常）"
                value={signedMan(steady.profit)}
                sub="返済・院長報酬後"
                tone={profitable ? "text-emerald-700" : "text-red-600"}
              />
              <Stat
                label="自費売上比率"
                value={`${nf(selfShare * 100, 0)}%`}
                sub={`自費 ${nf(steady.selfCount, 0)}件/月`}
              />
              <Stat
                label="固定費（月）"
                value={man(fixed)}
                sub={isFinite(beRevenue) ? `分岐点の月商 ${man(beRevenue)}` : undefined}
              />
              <Stat
                label="月次黒字化"
                value={timeline.breakEvenMonth ? `${timeline.breakEvenMonth}ヶ月目` : "36ヶ月以内なし"}
                tone={timeline.breakEvenMonth ? "text-emerald-700" : "text-red-600"}
              />
              <Stat
                label="初期投資の回収"
                value={timeline.payback ? `${timeline.payback}ヶ月目` : "36ヶ月以内なし"}
                sub={`初期投資 ${man(p.initialInvest)}`}
                tone={timeline.payback ? "text-emerald-700" : "text-red-600"}
              />
            </div>

            <Card>
              <h2 className="font-black">損益分岐点チャート</h2>
              <p className="mb-3 mt-1 text-xs leading-relaxed text-slate-500">
                売上線がコスト線を上回る地点が黒字化ラインです。青い縦線が現在の設定です。
              </p>
              <BreakEvenChart p={p} />
              <Legend
                items={[
                  { color: "#059669", label: "売上（保険＋自費）" },
                  { color: "#ef4444", label: "総コスト（変動費＋固定費）" },
                  { color: "#94a3b8", label: "固定費（返済・院長報酬込み）", dashed: true },
                ]}
              />
            </Card>

            <Card>
              <h2 className="font-black">開業後36ヶ月の累積キャッシュ</h2>
              <p className="mb-3 mt-1 text-xs leading-relaxed text-slate-500">
                立ち上がり（初月{p.startRatio}% → {p.rampMonths}ヶ月で100%）を考慮した、初期投資の回収時期です。
              </p>
              <CumulativeChart
                rows={timeline.rows}
                initialInvest={p.initialInvest}
                payback={timeline.payback}
                breakEvenMonth={timeline.breakEvenMonth}
              />
              <Legend
                items={[
                  { color: "#2563eb", label: "累積キャッシュ（初期投資控除後）" },
                  { color: "rgba(16,185,129,0.55)", label: "月次利益（緑：黒字／赤：赤字）", box: true },
                ]}
              />
            </Card>
          </>
        )}

        {/* ====================== 条件入力 ====================== */}
        {tab === "inputs" && (
          <>
            <h2 className="text-2xl font-black">条件入力</h2>
            <p className="-mt-2 text-xs text-slate-500">
              変更はすぐ上の要約に反映されます。入力値はこの端末に自動保存されます。
            </p>

            <Card>
              <p className="text-xs font-bold text-slate-500">プリセット</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setP({ ...preset.params });
                      setToast(`「${preset.name}」を適用しました。`);
                    }}
                    className="rounded-xl bg-slate-100 p-3 text-left active:bg-slate-200"
                  >
                    <span className="block text-sm font-black">{preset.name}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{preset.desc}</span>
                  </button>
                ))}
              </div>
            </Card>

            <Group title="患者数・診療日" defaultOpen>
              <Slider label="1日の来院数（延べ）" value={p.visitsPerDay} min={1} max={80} step={1} onChange={(v) => set("visitsPerDay", v)} format={(v) => `${v}人`} />
              <Slider label="月の診療日数" value={p.workDays} min={12} max={30} step={1} onChange={(v) => set("workDays", v)} format={(v) => `${v}日`} />
            </Group>

            <Group title="保険診療" defaultOpen>
              <Slider label="保険診療 平均単価" value={p.insuranceUnit} min={2000} max={15000} step={100} onChange={(v) => set("insuranceUnit", v)} format={yen} hint="再診中心の心療内科は4,000〜6,000円程度が目安" />
              <Slider label="保険診療 変動費率" value={p.insuranceVarRate} min={0} max={30} step={1} onChange={(v) => set("insuranceVarRate", v)} format={(v) => `${v}%`} hint="薬剤・検査外注・医療材料など" />
            </Group>

            <Group title="自由診療（自費）" defaultOpen>
              <Slider label="自費移行率" value={p.selfPayRate} min={0} max={100} step={1} onChange={(v) => set("selfPayRate", v)} format={(v) => `${v}%`} hint="来院患者のうち自費メニューを利用する割合" />
              <Slider label="自費平均単価" value={p.selfPayUnit} min={3000} max={100000} step={500} onChange={(v) => set("selfPayUnit", v)} format={yen} />
              <Slider label="自費リピート率" value={p.selfPayRepeat} min={0} max={200} step={5} onChange={(v) => set("selfPayRepeat", v)} format={(v) => `${v}%`} hint="同月内の追加購入・継続プログラム分（売上に +x% 上乗せ）" />
              <Slider label="自費原価率" value={p.selfPayCostRate} min={0} max={80} step={1} onChange={(v) => set("selfPayCostRate", v)} format={(v) => `${v}%`} hint="サプリ・点滴・検査原価など" />
            </Group>

            <Group title="固定費">
              <Slider label="家賃" value={p.rent} min={0} max={2000000} step={10000} onChange={(v) => set("rent", v)} format={yen} />
              <Slider label="人件費（看護師・受付・心理士等）" value={p.labor} min={0} max={5000000} step={50000} onChange={(v) => set("labor", v)} format={yen} hint="社会保険料などの会社負担込み" />
              <Slider label="その他固定費" value={p.otherFixed} min={0} max={2000000} step={10000} onChange={(v) => set("otherFixed", v)} format={yen} hint="広告費・リース・保守・水道光熱・システム等" />
              <Slider label="院長報酬（役員報酬）" value={p.doctorPay} min={0} max={3000000} step={50000} onChange={(v) => set("doctorPay", v)} format={yen} />
              <Slider label="借入返済（月）" value={p.loanRepay} min={0} max={2000000} step={10000} onChange={(v) => set("loanRepay", v)} format={yen} />
            </Group>

            <Group title="開業計画">
              <Slider label="初期投資（自己資金負担分）" value={p.initialInvest} min={0} max={50000000} step={500000} onChange={(v) => set("initialInvest", v)} format={man} />
              <Slider label="目標達成までの月数" value={p.rampMonths} min={1} max={36} step={1} onChange={(v) => set("rampMonths", v)} format={(v) => `${v}ヶ月`} hint="患者数が設定値に到達するまでの立ち上がり期間" />
              <Slider label="開業1ヶ月目の達成率" value={p.startRatio} min={5} max={100} step={5} onChange={(v) => set("startRatio", v)} format={(v) => `${v}%`} />
              <Slider label="目標月間利益" value={p.targetProfit} min={0} max={5000000} step={50000} onChange={(v) => set("targetProfit", v)} format={yen} hint="返済・院長報酬を払った後に残したい利益" />
            </Group>

            <Card className="space-y-3">
              <button
                type="button"
                onClick={downloadCsv}
                className="w-full rounded-full bg-slate-900 p-4 font-black text-white"
              >
                結果をCSVで保存（Excel用）
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm("すべての入力を初期値に戻しますか？")) return;
                  setP({ ...DEFAULT_PARAMS });
                  setToast("初期値に戻しました。");
                }}
                className="w-full rounded-full p-3 text-sm font-bold text-red-600 ring-1 ring-red-200"
              >
                初期値に戻す
              </button>
            </Card>
          </>
        )}

        {/* ====================== 分析 ====================== */}
        {tab === "analysis" && (
          <>
            <h2 className="text-2xl font-black">分析</h2>

            <Card className="text-center">
              <p className="text-xs font-bold text-slate-500">目標から逆算</p>
              <p className="mt-1 text-sm">
                月間利益 <b>{man(p.targetProfit)}</b> を達成するには
              </p>
              <p className="my-2 text-5xl font-black text-emerald-700">
                {isFinite(requiredVisits) ? `${nf(requiredVisits, 1)}人/日` : "到達不可"}
              </p>
              <p className="text-xs text-slate-500">
                {isFinite(requiredVisits)
                  ? `現在（${p.visitsPerDay}人/日）との差：${requiredVisits - p.visitsPerDay >= 0 ? "+" : ""}${nf(requiredVisits - p.visitsPerDay, 1)}人/日`
                  : "限界利益がマイナスです。単価・原価率を見直してください。"}
              </p>
              {isFinite(requiredVisits) && requiredVisits > 40 && (
                <p className="mt-3 rounded-xl bg-amber-50 p-3 text-left text-xs leading-relaxed text-amber-900">
                  1日40人超は、1人の医師では診察時間の確保が難しい水準です。自費移行率・単価の改善で必要来院数を下げる方法も検討してください。
                </p>
              )}
            </Card>

            <Card>
              <h3 className="font-black">もしも分析</h3>
              <p className="mb-2 mt-1 text-xs text-slate-500">
                現在の設定から1項目だけ変えた場合の、月間利益の変化です。
              </p>
              <ul className="divide-y divide-slate-100">
                {whatIfs.map((w) => (
                  <li key={w.label} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span>{w.label}</span>
                    <span className={`shrink-0 font-black ${w.diff >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                      {signedMan(w.diff)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>

            <Card>
              <h3 className="font-black">来院数 × 自費移行率 の利益マップ</h3>
              <div className="mt-3">
                <Heatmap p={p} />
              </div>
            </Card>

            <Card>
              <h3 className="font-black">月次の収支内訳（定常月）</h3>
              <div className="mt-3 space-y-3">
                {breakdown.map((b) => (
                  <div key={b.label}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span>{b.label}</span>
                      <span className="shrink-0 font-bold tabular-nums">
                        {b.sign}
                        {man(b.value)}
                      </span>
                    </div>
                    <div className="mt-1">
                      <ProgressBar value={b.value} max={breakdownMax} color={b.color} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 font-black">
                <span>月間利益</span>
                <span className={profitable ? "text-emerald-600" : "text-red-600"}>{signedMan(steady.profit)}</span>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                ※ 税金（法人税・所得税等）は含まれていません。実際の手残りは税引後で別途ご確認ください。
              </p>
            </Card>

            <Card>
              <h3 className="font-black">シナリオ比較</h3>
              <p className="mb-3 mt-1 text-xs text-slate-500">
                条件を保存してから入力を変えると、保存時点との差を確認できます。
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={saveSnapshot}
                  className="flex-1 rounded-full bg-slate-900 p-3 text-sm font-black text-white"
                >
                  現在の条件を保存
                </button>
                {snapshot && (
                  <button
                    type="button"
                    onClick={() => setSnapshot(null)}
                    className="rounded-full px-4 text-sm font-bold text-red-600 ring-1 ring-red-200"
                  >
                    削除
                  </button>
                )}
              </div>

              {snapshot && (
                <div className="mt-4 text-xs">
                  <p className="mb-2 rounded-lg bg-slate-50 p-2 text-slate-500">{snapshot.label}</p>
                  <div className="grid grid-cols-4 gap-x-2 border-b border-slate-200 pb-1 font-bold text-slate-500">
                    <span>項目</span>
                    <span className="text-right">保存時</span>
                    <span className="text-right">現在</span>
                    <span className="text-right">差</span>
                  </div>
                  {[
                    {
                      label: "月間売上",
                      before: man(snapshot.revenue),
                      now: man(steady.revenue),
                      diff: signedMan(steady.revenue - snapshot.revenue),
                      good: steady.revenue - snapshot.revenue >= 0,
                    },
                    {
                      label: "月間利益",
                      before: man(snapshot.profit),
                      now: man(steady.profit),
                      diff: signedMan(steady.profit - snapshot.profit),
                      good: steady.profit - snapshot.profit >= 0,
                    },
                    {
                      label: "分岐点(人/日)",
                      before: isFinite(snapshot.beVisitsPerDay) ? nf(snapshot.beVisitsPerDay, 1) : "—",
                      now: isFinite(be) ? nf(be, 1) : "—",
                      diff:
                        isFinite(be) && isFinite(snapshot.beVisitsPerDay)
                          ? `${be - snapshot.beVisitsPerDay >= 0 ? "+" : ""}${nf(be - snapshot.beVisitsPerDay, 1)}`
                          : "—",
                      good: !(isFinite(be) && isFinite(snapshot.beVisitsPerDay)) || be - snapshot.beVisitsPerDay <= 0,
                    },
                    {
                      label: "月次黒字化",
                      before: snapshot.breakEvenMonth ? `${snapshot.breakEvenMonth}ヶ月目` : "なし",
                      now: timeline.breakEvenMonth ? `${timeline.breakEvenMonth}ヶ月目` : "なし",
                      diff: "—",
                      good: true,
                    },
                    {
                      label: "投資回収",
                      before: snapshot.payback ? `${snapshot.payback}ヶ月目` : "なし",
                      now: timeline.payback ? `${timeline.payback}ヶ月目` : "なし",
                      diff: "—",
                      good: true,
                    },
                  ].map((row) => (
                    <div key={row.label} className="grid grid-cols-4 items-center gap-x-2 border-b border-slate-100 py-2.5">
                      <span className="font-bold">{row.label}</span>
                      <span className="text-right">{row.before}</span>
                      <span className="text-right">{row.now}</span>
                      <span
                        className={`text-right font-black ${
                          row.diff === "—" ? "text-slate-400" : row.good ? "text-emerald-600" : "text-red-600"
                        }`}
                      >
                        {row.diff}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <p className="px-1 text-[11px] leading-relaxed text-slate-500">
              ※ 本シミュレーターは簡易モデルによる試算です。診療報酬改定、実際の患者動態、税金・社会保険、減価償却等は反映していません。
              開業計画の最終判断は、税理士・医業コンサルタント等の専門家にご相談ください。
            </p>
          </>
        )}
      </main>

      {/* ---------- 下部タブ ---------- */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-lg grid-cols-3">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-current={tab === item.key ? "page" : undefined}
              onClick={() => {
                setTab(item.key);
                window.scrollTo({ top: 0 });
              }}
              className={`flex flex-col items-center gap-1 py-3 text-[11px] font-bold ${
                tab === item.key ? "text-slate-950" : "text-slate-400"
              }`}
            >
              <Icon name={item.key} />
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-full bg-slate-900 px-5 py-3 text-center text-sm font-bold text-white shadow-xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}