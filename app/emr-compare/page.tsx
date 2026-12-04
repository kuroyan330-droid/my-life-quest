'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

/* =========================================================
   型定義
   ========================================================= */
type Kind = 'emr' | 'booking' | 'both';
type VStatus = 'candidate' | 'quoting' | 'demo' | 'top' | 'dropped';
type TaxMode = 'incl' | 'excl';
type TabKey = 'compare' | 'cards' | 'edit';

type VOption = {
  id: string;
  label: string;
  initial: number; // オプションの初期費用（円）
  monthly: number; // オプションの月額（円）
  enabled: boolean; // 導入する想定かどうか
};

type Vendor = {
  id: string;
  name: string;
  kind: Kind;
  status: VStatus;
  included: boolean; // 比較に含めるか
  initialFee: number; // 初期費用（導入・設定）
  monthlyFee: number; // 月額基本料
  supportFee: number; // 保守・サポート費（月額）
  hardwareFee: number; // 端末・機器費（初期）
  hardwareLife: number; // 買い替え年数（0=買い替えなし）
  exitFee: number; // 解約・乗り換え時の費用（参考）
  options: VOption[];
  ratings: Record<string, number>; // 評価項目ID → 0〜5（0=未評価）
  pros: string;
  cons: string;
  memo: string;
  checks: Record<string, boolean>;
};

type Criterion = { id: string; label: string; weight: number };
type Settings = { taxMode: TaxMode; priceUp: number; horizon: number };
type AppState = { settings: Settings; criteria: Criterion[]; vendors: Vendor[] };

type Parts = {
  initial: number;
  hardware: number;
  base: number;
  options: number;
  support: number;
};

type Calc = {
  v: Vendor;
  color: string;
  series: number[]; // 0〜MAX_YEARS年の累計
  partsH: Parts;
  totalH: number;
  monthly: number; // 運用開始後の月額合計（税込換算）
  monthlyBase: number;
  monthlyOptions: number;
  monthlySupport: number;
  upfront: number; // 導入時の費用
  y1: number;
  y3: number;
  y5: number;
  score: number | null;
  rated: number;
  checksDone: number;
};

/* =========================================================
   定数
   ========================================================= */
const STORAGE_KEY = 'clinic-emr-compare-v1';
const MAX_YEARS = 10;
const HORIZONS = [1, 3, 5, 7, 10];

const PALETTE = ['#0d9488', '#6366f1', '#f59e0b', '#ec4899', '#3b82f6', '#8b5cf6', '#ef4444', '#14b8a6'];

const KIND_LABEL: Record<Kind, string> = {
  emr: '電子カルテ',
  booking: '予約システム',
  both: 'カルテ＋予約（一体型）',
};

const STATUS_META: Record<VStatus, { label: string; color: string; bg: string }> = {
  candidate: { label: '候補', color: '#475569', bg: '#e2e8f0' },
  quoting: { label: '見積り依頼中', color: '#b45309', bg: '#fef3c7' },
  demo: { label: 'デモ済み', color: '#1d4ed8', bg: '#dbeafe' },
  top: { label: '本命', color: '#047857', bg: '#d1fae5' },
  dropped: { label: '見送り', color: '#b91c1c', bg: '#fee2e2' },
};
const STATUS_KEYS = Object.keys(STATUS_META) as VStatus[];

const CHECKLIST: { id: string; label: string }[] = [
  { id: 'quote', label: '見積書を取得した' },
  { id: 'demo', label: 'デモ・無料体験を試した' },
  { id: 'term', label: '契約期間・違約金・解約条件を確認した' },
  { id: 'price', label: '値上げのルールと過去の改定を確認した' },
  { id: 'migrate', label: 'データ移行・エクスポートの方法を確認した' },
  { id: 'support', label: 'サポートの窓口・対応時間を確認した' },
  { id: 'selfpay', label: '自費診療の会計・請求に対応していることを確認した' },
  { id: 'ref', label: '導入済みの他院の声を聞いた' },
];

const OPTION_PRESETS = [
  'Web問診',
  'オンライン予約',
  '自動精算機連携',
  '自費メニュー・物販管理',
  'オンライン診療',
  'LINE連携・リマインド',
  '患者向けアプリ',
  '画像・ファイリング連携',
  'その他のオプション',
];

const PART_META: { key: keyof Parts; label: string; color: string }[] = [
  { key: 'initial', label: '初期費用（導入・設定・オプション初期）', color: '#6366f1' },
  { key: 'hardware', label: '端末・機器（買い替え含む）', color: '#f59e0b' },
  { key: 'base', label: '月額基本料', color: '#0d9488' },
  { key: 'options', label: 'オプション月額', color: '#ec4899' },
  { key: 'support', label: '保守・サポート', color: '#3b82f6' },
];

const DEFAULT_CRITERIA: Criterion[] = [
  { id: 'integrative', label: '統合医療・自費診療への使いやすさ', weight: 3 },
  { id: 'support', label: 'サポート対応', weight: 2 },
  { id: 'usability', label: '操作性（画面の分かりやすさ）', weight: 2 },
  { id: 'booking', label: '予約・問診などの連携', weight: 2 },
  { id: 'portability', label: 'データ移行・乗り換えやすさ', weight: 1 },
];

/* =========================================================
   サンプルデータ（すべて仮の数字です）
   ========================================================= */
const opt = (id: string, label: string, initial: number, monthly: number, enabled = true): VOption => ({
  id,
  label,
  initial,
  monthly,
  enabled,
});

function blankVendor(id: string, name: string): Vendor {
  return {
    id,
    name,
    kind: 'both',
    status: 'candidate',
    included: true,
    initialFee: 0,
    monthlyFee: 0,
    supportFee: 0,
    hardwareFee: 0,
    hardwareLife: 5,
    exitFee: 0,
    options: [],
    ratings: {},
    pros: '',
    cons: '',
    memo: '',
    checks: {},
  };
}

function buildSample(): AppState {
  const a: Vendor = {
    ...blankVendor('va', 'A社（例）'),
    kind: 'both',
    status: 'quoting',
    initialFee: 500000,
    monthlyFee: 30000,
    supportFee: 0,
    hardwareFee: 800000,
    hardwareLife: 5,
    exitFee: 200000,
    options: [
      opt('a1', 'Web問診', 0, 5000),
      opt('a2', '自動精算機連携', 100000, 3000),
      opt('a3', '自費メニュー・物販管理', 0, 8000),
      opt('a4', 'オンライン予約', 0, 5000, false),
    ],
    ratings: { integrative: 4, support: 3, usability: 4, booking: 3, portability: 3 },
    pros: '画面が見やすく、自費メニューの登録がしやすい。',
    cons: 'オプションを足すと月額が上がりやすい。',
    memo: 'これはサンプルです。実際の見積りの数字に書き換えてください。',
    checks: { quote: true },
  };
  const b: Vendor = {
    ...blankVendor('vb', 'B社（例）'),
    kind: 'both',
    status: 'demo',
    initialFee: 200000,
    monthlyFee: 45000,
    supportFee: 0,
    hardwareFee: 600000,
    hardwareLife: 5,
    exitFee: 0,
    options: [
      opt('b1', 'Web問診', 0, 3000),
      opt('b2', '自動精算機連携', 50000, 2000),
      opt('b3', '自費メニュー・物販管理', 0, 5000),
    ],
    ratings: { integrative: 3, support: 4, usability: 3, booking: 4, portability: 4 },
    pros: 'クラウド型でサポートが手厚い。データを書き出しやすい。',
    cons: '月額基本料が高め。',
    memo: '',
    checks: { quote: true, demo: true },
  };
  const c: Vendor = {
    ...blankVendor('vc', 'C社（例）'),
    kind: 'emr',
    status: 'candidate',
    initialFee: 1500000,
    monthlyFee: 15000,
    supportFee: 10000,
    hardwareFee: 1500000,
    hardwareLife: 5,
    exitFee: 500000,
    options: [opt('c1', 'Web問診', 200000, 6000), opt('c2', '自費メニュー・物販管理', 300000, 0)],
    ratings: { integrative: 2, support: 3, usability: 2, booking: 2, portability: 2 },
    pros: '月額が安い。院内サーバー型で、使い慣れている医師が多い。',
    cons: '初期費用が高く、予約との連携は別途必要。',
    memo: '',
    checks: {},
  };
  return {
    settings: { taxMode: 'incl', priceUp: 2, horizon: 5 },
    criteria: DEFAULT_CRITERIA.map((x) => ({ ...x })),
    vendors: [a, b, c],
  };
}

/* =========================================================
   ユーティリティ
   ========================================================= */
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const nf = (n: number) => Math.round(n).toLocaleString('ja-JP');
const yen = (n: number) => `${nf(n)}円`;
const man = (n: number) => `${(n / 10000).toLocaleString('ja-JP', { maximumFractionDigits: 1 })}万円`;
const num = (v: unknown, fb: number) => (typeof v === 'number' && isFinite(v) ? v : fb);
const str = (v: unknown, fb: string) => (typeof v === 'string' ? v : fb);
const toNum = (s: string) => Math.max(0, Number(s) || 0);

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

const zeroParts = (): Parts => ({ initial: 0, hardware: 0, base: 0, options: 0, support: 0 });
const sumParts = (p: Parts) => p.initial + p.hardware + p.base + p.options + p.support;

function optionTotals(v: Vendor) {
  const on = v.options.filter((o) => o.enabled);
  return {
    initial: on.reduce((s, o) => s + o.initial, 0),
    monthly: on.reduce((s, o) => s + o.monthly, 0),
  };
}

// 導入からY年目までの累計コスト（内訳つき）
function costTo(v: Vendor, years: number, s: Settings): Parts {
  const tax = s.taxMode === 'excl' ? 1.1 : 1;
  const up = 1 + s.priceUp / 100;
  const ot = optionTotals(v);
  const parts = zeroParts();
  parts.initial = (v.initialFee + ot.initial) * tax;
  parts.hardware = v.hardwareFee * tax;
  for (let y = 1; y <= years; y++) {
    const f = Math.pow(up, y - 1) * 12 * tax;
    parts.base += v.monthlyFee * f;
    parts.options += ot.monthly * f;
    parts.support += v.supportFee * f;
    if (v.hardwareLife > 0 && y > 1 && (y - 1) % v.hardwareLife === 0) {
      parts.hardware += v.hardwareFee * tax;
    }
  }
  return parts;
}

function scoreOf(v: Vendor, criteria: Criterion[]): { score: number | null; rated: number } {
  let got = 0;
  let max = 0;
  let rated = 0;
  for (const c of criteria) {
    const r = v.ratings[c.id] ?? 0;
    if (r > 0) {
      got += r * c.weight;
      max += 5 * c.weight;
      rated += 1;
    }
  }
  return { score: max > 0 ? (got / max) * 100 : null, rated };
}

function sanitize(raw: unknown): AppState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.vendors)) return null;

  const sRaw = (typeof r.settings === 'object' && r.settings !== null ? r.settings : {}) as Record<string, unknown>;
  const horizon = num(sRaw.horizon, 5);
  const settings: Settings = {
    taxMode: sRaw.taxMode === 'excl' ? 'excl' : 'incl',
    priceUp: clamp(num(sRaw.priceUp, 2), 0, 30),
    horizon: HORIZONS.includes(horizon) ? horizon : 5,
  };

  const criteria: Criterion[] = [];
  if (Array.isArray(r.criteria)) {
    for (const item of r.criteria) {
      if (typeof item !== 'object' || item === null) continue;
      const c = item as Record<string, unknown>;
      if (typeof c.id !== 'string') continue;
      criteria.push({ id: c.id, label: str(c.label, ''), weight: clamp(Math.floor(num(c.weight, 2)), 1, 3) });
    }
  }
  if (criteria.length === 0) DEFAULT_CRITERIA.forEach((x) => criteria.push({ ...x }));

  const vendors: Vendor[] = [];
  for (const item of r.vendors) {
    if (typeof item !== 'object' || item === null) continue;
    const v = item as Record<string, unknown>;
    if (typeof v.id !== 'string') continue;

    const options: VOption[] = [];
    if (Array.isArray(v.options)) {
      for (const oi of v.options) {
        if (typeof oi !== 'object' || oi === null) continue;
        const o = oi as Record<string, unknown>;
        if (typeof o.id !== 'string') continue;
        options.push({
          id: o.id,
          label: str(o.label, ''),
          initial: Math.max(0, num(o.initial, 0)),
          monthly: Math.max(0, num(o.monthly, 0)),
          enabled: o.enabled !== false,
        });
      }
    }

    const ratings: Record<string, number> = {};
    if (typeof v.ratings === 'object' && v.ratings !== null) {
      for (const [k, val] of Object.entries(v.ratings as Record<string, unknown>)) {
        if (typeof val === 'number') ratings[k] = clamp(Math.floor(val), 0, 5);
      }
    }
    const checks: Record<string, boolean> = {};
    if (typeof v.checks === 'object' && v.checks !== null) {
      for (const [k, val] of Object.entries(v.checks as Record<string, unknown>)) {
        if (typeof val === 'boolean') checks[k] = val;
      }
    }

    vendors.push({
      id: v.id,
      name: str(v.name, '名称未設定'),
      kind: v.kind === 'emr' || v.kind === 'booking' || v.kind === 'both' ? v.kind : 'both',
      status:
        typeof v.status === 'string' && (STATUS_KEYS as string[]).includes(v.status)
          ? (v.status as VStatus)
          : 'candidate',
      included: v.included !== false,
      initialFee: Math.max(0, num(v.initialFee, 0)),
      monthlyFee: Math.max(0, num(v.monthlyFee, 0)),
      supportFee: Math.max(0, num(v.supportFee, 0)),
      hardwareFee: Math.max(0, num(v.hardwareFee, 0)),
      hardwareLife: Math.max(0, Math.floor(num(v.hardwareLife, 5))),
      exitFee: Math.max(0, num(v.exitFee, 0)),
      options,
      ratings,
      pros: str(v.pros, ''),
      cons: str(v.cons, ''),
      memo: str(v.memo, ''),
      checks,
    });
  }
  return { settings, criteria, vendors };
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function download(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* =========================================================
   小さな部品
   ========================================================= */
function StatusChip({ status }: { status: VStatus }) {
  const m = STATUS_META[status];
  return (
    <span className="chip-status" style={{ color: m.color, background: m.bg }}>
      {m.label}
    </span>
  );
}

function Stars({ value }: { value: number }) {
  if (value <= 0) return <span className="stars-none">未評価</span>;
  return (
    <span className="stars" aria-label={`5点中${value}点`}>
      {'★'.repeat(value)}
      <span className="stars-off">{'★'.repeat(5 - value)}</span>
    </span>
  );
}

function StarInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="star-input">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`star-btn ${n <= value ? 'star-on' : ''}`}
          onClick={() => onChange(n === value ? 0 : n)}
          aria-label={`${n}点`}
        >
          ★
        </button>
      ))}
      <button type="button" className="star-clear" onClick={() => onChange(0)}>
        クリア
      </button>
    </div>
  );
}

/* =========================================================
   グラフ：累計コストの推移
   ========================================================= */
function LineChart({
  series,
  horizon,
}: {
  series: { id: string; name: string; color: string; values: number[]; best: boolean }[];
  horizon: number;
}) {
  const W = 960;
  const H = 320;
  const ml = 72;
  const mr = 28;
  const mt = 24;
  const mb = 46;
  if (series.length === 0) return null;

  const maxV = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(0, maxV * 1.05, 5);
  const yMax = ticks[ticks.length - 1] || 1;
  const xs = (i: number) => ml + (i / horizon) * (W - ml - mr);
  const ys = (v: number) => H - mb - (v / yMax) * (H - mt - mb);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="累計コストの推移">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={ml} x2={W - mr} y1={ys(t)} y2={ys(t)} stroke="#e5e7eb" />
          <text x={ml - 8} y={ys(t) + 4} textAnchor="end" fontSize="11" fill="#6b7280">
            {nf(t / 10000)}万
          </text>
        </g>
      ))}
      {Array.from({ length: horizon + 1 }).map((_, i) => (
        <text key={i} x={xs(i)} y={H - mb + 18} textAnchor="middle" fontSize="11" fill="#6b7280">
          {i === 0 ? '導入時' : `${i}年`}
        </text>
      ))}
      {series.map((s) => {
        const path = s.values.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xs(i)} ${ys(v)}`).join(' ');
        return (
          <g key={s.id}>
            <path d={path} fill="none" stroke={s.color} strokeWidth={s.best ? 4 : 2.5} />
            {s.values.map((v, i) => (
              <circle key={i} cx={xs(i)} cy={ys(v)} r={s.best ? 5 : 4} fill={s.color} stroke="#fff" strokeWidth="1.5">
                <title>{`${s.name}：${i === 0 ? '導入時' : `${i}年目`} ${man(v)}`}</title>
              </circle>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/* =========================================================
   グラフ：費用の内訳（積み上げ横棒）
   ========================================================= */
function StackedBars({
  rows,
}: {
  rows: { id: string; name: string; parts: Parts; total: number }[];
}) {
  const W = 960;
  const labelW = 150;
  const rightW = 110;
  const rowH = 46;
  const H = rows.length * rowH + 16;
  if (rows.length === 0) return null;
  const maxT = Math.max(1, ...rows.map((r) => r.total));
  const barMax = W - labelW - rightW;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="費用の内訳">
      {rows.map((r, i) => {
        const y = 8 + i * rowH;
        let x = labelW;
        return (
          <g key={r.id}>
            <text x={labelW - 10} y={y + 22} textAnchor="end" fontSize="13" fontWeight="700" fill="#1f2937">
              {r.name.length > 10 ? `${r.name.slice(0, 10)}…` : r.name}
            </text>
            {PART_META.map((p) => {
              const w = (r.parts[p.key] / maxT) * barMax;
              if (w <= 0) return null;
              const seg = (
                <rect key={p.key} x={x} y={y + 6} width={w} height={26} fill={p.color}>
                  <title>{`${p.label}：${man(r.parts[p.key])}`}</title>
                </rect>
              );
              x += w;
              return seg;
            })}
            <text x={x + 8} y={y + 24} fontSize="13" fontWeight="800" fill="#0f172a">
              {man(r.total)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* =========================================================
   グラフ：コスト × 評価マップ
   ========================================================= */
function Scatter({ points }: { points: { id: string; name: string; color: string; x: number; y: number }[] }) {
  const W = 960;
  const H = 340;
  const ml = 60;
  const mr = 40;
  const mt = 24;
  const mb = 46;
  if (points.length === 0) return null;

  const maxX = Math.max(1, ...points.map((p) => p.x));
  const xTicks = niceTicks(0, maxX * 1.15, 5);
  const xMax = xTicks[xTicks.length - 1] || 1;
  const xs = (v: number) => ml + (v / xMax) * (W - ml - mr);
  const ys = (v: number) => H - mb - (v / 100) * (H - mt - mb);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="コストと評価のマップ">
      {[0, 25, 50, 75, 100].map((t) => (
        <g key={t}>
          <line x1={ml} x2={W - mr} y1={ys(t)} y2={ys(t)} stroke="#e5e7eb" />
          <text x={ml - 8} y={ys(t) + 4} textAnchor="end" fontSize="11" fill="#6b7280">
            {t}点
          </text>
        </g>
      ))}
      {xTicks.map((t) => (
        <text key={t} x={xs(t)} y={H - mb + 18} textAnchor="middle" fontSize="11" fill="#6b7280">
          {nf(t / 10000)}万
        </text>
      ))}
      <text x={(ml + W - mr) / 2} y={H - 8} textAnchor="middle" fontSize="12" fill="#374151">
        累計コスト（左ほど安い）
      </text>
      {points.map((p) => {
        const flip = xs(p.x) > W * 0.75;
        return (
          <g key={p.id}>
            <circle cx={xs(p.x)} cy={ys(p.y)} r="10" fill={p.color} fillOpacity="0.85" stroke="#fff" strokeWidth="2">
              <title>{`${p.name}：${man(p.x)} ／ ${Math.round(p.y)}点`}</title>
            </circle>
            <text
              x={xs(p.x) + (flip ? -16 : 16)}
              y={ys(p.y) + 4}
              textAnchor={flip ? 'end' : 'start'}
              fontSize="12"
              fontWeight="700"
              fill="#1f2937"
            >
              {p.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* =========================================================
   メインページ
   ========================================================= */
export default function EmrComparePage() {
  const [state, setState] = useState<AppState>(() => buildSample());
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<TabKey>('compare');
  const [selId, setSelId] = useState<string | null>(null);
  const [optPreset, setOptPreset] = useState<string>(OPTION_PRESETS[0]);

  // 保存データの読み込み
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = sanitize(JSON.parse(raw));
        if (s) setState(s);
      }
    } catch {
      // 読み込みに失敗した場合はサンプルのまま
    }
    setLoaded(true);
  }, []);

  // 自動保存
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // 保存に失敗しても画面は動かし続ける
    }
  }, [state, loaded]);

  const { settings, criteria, vendors } = state;
  const H = settings.horizon;
  const taxFactor = settings.taxMode === 'excl' ? 1.1 : 1;

  /* ---- 計算 ---- */
  const calcs: Calc[] = useMemo(() => {
    return vendors.map((v, i) => {
      const series: number[] = [];
      for (let y = 0; y <= MAX_YEARS; y++) series.push(sumParts(costTo(v, y, settings)));
      const partsH = costTo(v, H, settings);
      const ot = optionTotals(v);
      const sc = scoreOf(v, criteria);
      return {
        v,
        color: PALETTE[i % PALETTE.length],
        series,
        partsH,
        totalH: sumParts(partsH),
        monthly: (v.monthlyFee + ot.monthly + v.supportFee) * taxFactor,
        monthlyBase: v.monthlyFee * taxFactor,
        monthlyOptions: ot.monthly * taxFactor,
        monthlySupport: v.supportFee * taxFactor,
        upfront: (v.initialFee + ot.initial + v.hardwareFee) * taxFactor,
        y1: series[1],
        y3: series[3],
        y5: series[5],
        score: sc.score,
        rated: sc.rated,
        checksDone: CHECKLIST.filter((c) => v.checks[c.id]).length,
      };
    });
  }, [vendors, criteria, settings, H, taxFactor]);

  const active = calcs.filter((c) => c.v.included);

  const cheapestH = active.length ? active.reduce((a, b) => (b.totalH < a.totalH ? b : a)) : null;
  const priciestH = active.length ? active.reduce((a, b) => (b.totalH > a.totalH ? b : a)) : null;
  const scored = active.filter((c) => c.score !== null);
  const topScore = scored.length ? scored.reduce((a, b) => ((b.score ?? 0) > (a.score ?? 0) ? b : a)) : null;
  const best1 = active.length ? Math.min(...active.map((c) => c.y1)) : 0;
  const best3 = active.length ? Math.min(...active.map((c) => c.y3)) : 0;
  const best5 = active.length ? Math.min(...active.map((c) => c.y5)) : 0;

  // 年ごとの最安が入れ替わるポイント
  const leaderText = useMemo(() => {
    if (active.length < 2) return '';
    const leaders: { year: number; c: Calc }[] = [];
    for (let y = 1; y <= MAX_YEARS; y++) {
      const best = active.reduce((a, b) => (b.series[y] < a.series[y] ? b : a));
      const last = leaders[leaders.length - 1];
      if (!last || last.c.v.id !== best.v.id) leaders.push({ year: y, c: best });
    }
    if (leaders.length === 1) return `${leaders[0].c.v.name} が、1年目から${MAX_YEARS}年目まで一貫して最安です。`;
    const first = leaders[0];
    const rest = leaders
      .slice(1)
      .map((l) => `${l.year}年目から ${l.c.v.name}`)
      .join('、');
    return `1年目の最安は ${first.c.v.name} ですが、${rest} が最安に入れ替わります。短期の安さだけで選ぶと、長期では割高になる可能性があります。`;
  }, [active]);

  // 値上げの影響が最も大きい候補
  const priceUpImpact = useMemo(() => {
    if (settings.priceUp <= 0 || active.length === 0) return null;
    const rows = active.map((c) => {
      const base = sumParts(costTo(c.v, H, { ...settings, priceUp: 0 }));
      return { name: c.v.name, diff: c.totalH - base };
    });
    return rows.reduce((a, b) => (b.diff > a.diff ? b : a));
  }, [active, settings, H]);

  /* ---- 更新系 ---- */
  const sel = vendors.find((v) => v.id === selId) ?? vendors[0] ?? null;
  const selCalc = sel ? calcs.find((c) => c.v.id === sel.id) ?? null : null;

  const updateVendor = (id: string, patch: Partial<Vendor>) =>
    setState((s) => ({ ...s, vendors: s.vendors.map((v) => (v.id === id ? { ...v, ...patch } : v)) }));

  const updateOption = (vid: string, oid: string, patch: Partial<VOption>) =>
    setState((s) => ({
      ...s,
      vendors: s.vendors.map((v) =>
        v.id !== vid ? v : { ...v, options: v.options.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }
      ),
    }));

  const addOption = (vid: string) =>
    setState((s) => ({
      ...s,
      vendors: s.vendors.map((v) =>
        v.id !== vid
          ? v
          : {
              ...v,
              options: [
                ...v.options,
                {
                  id: `o${Date.now()}${Math.floor(Math.random() * 1000)}`,
                  label: optPreset,
                  initial: 0,
                  monthly: 0,
                  enabled: true,
                },
              ],
            }
      ),
    }));

  const deleteOption = (vid: string, oid: string) =>
    setState((s) => ({
      ...s,
      vendors: s.vendors.map((v) => (v.id !== vid ? v : { ...v, options: v.options.filter((o) => o.id !== oid) })),
    }));

  const setRating = (vid: string, cid: string, value: number) =>
    setState((s) => ({
      ...s,
      vendors: s.vendors.map((v) => (v.id !== vid ? v : { ...v, ratings: { ...v.ratings, [cid]: value } })),
    }));

  const setCheck = (vid: string, cid: string, value: boolean) =>
    setState((s) => ({
      ...s,
      vendors: s.vendors.map((v) => (v.id !== vid ? v : { ...v, checks: { ...v.checks, [cid]: value } })),
    }));

  const addVendor = () => {
    const id = `v${Date.now()}`;
    const letter = String.fromCharCode(65 + (vendors.length % 26));
    setState((s) => ({ ...s, vendors: [...s.vendors, blankVendor(id, `${letter}社`)] }));
    setSelId(id);
    setTab('edit');
  };

  const duplicateVendor = (v: Vendor) => {
    const id = `v${Date.now()}`;
    const copy: Vendor = {
      ...v,
      id,
      name: `${v.name}（コピー）`,
      options: v.options.map((o) => ({ ...o, id: `${id}-${o.id}` })),
      ratings: { ...v.ratings },
      checks: { ...v.checks },
    };
    setState((s) => ({ ...s, vendors: [...s.vendors, copy] }));
    setSelId(id);
  };

  const deleteVendor = (v: Vendor) => {
    if (!window.confirm(`「${v.name}」を削除します。よろしいですか？`)) return;
    setState((s) => ({ ...s, vendors: s.vendors.filter((x) => x.id !== v.id) }));
    setSelId(null);
  };

  const updateCriterion = (id: string, patch: Partial<Criterion>) =>
    setState((s) => ({ ...s, criteria: s.criteria.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  const addCriterion = () =>
    setState((s) => ({
      ...s,
      criteria: [...s.criteria, { id: `c${Date.now()}`, label: '新しい評価項目', weight: 2 }],
    }));

  const deleteCriterion = (id: string) => {
    if (state.criteria.length <= 1) {
      window.alert('評価項目は最低1つ必要です。');
      return;
    }
    setState((s) => ({ ...s, criteria: s.criteria.filter((c) => c.id !== id) }));
  };

  const resetSample = () => {
    if (!window.confirm('入力した内容をすべて消して、サンプルに戻します。よろしいですか？')) return;
    setState(buildSample());
    setSelId(null);
  };

  const exportJson = () => download('emr-compare.json', JSON.stringify(state, null, 2), 'application/json');

  const onImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const s = sanitize(JSON.parse(String(reader.result)));
        if (s) {
          setState(s);
          setSelId(null);
        } else {
          window.alert('読み込めない形式のファイルです。');
        }
      } catch {
        window.alert('ファイルの読み込みに失敗しました。');
      }
    };
    reader.readAsText(f);
    e.target.value = '';
  };

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push('電子カルテ・予約システム 導入比較');
    lines.push(`金額の入力,${settings.taxMode === 'excl' ? '税抜（税10%を加算して計算）' : '税込'}`);
    lines.push(`年間の値上げ想定(%),${settings.priceUp}`);
    lines.push('');
    lines.push('【コスト比較（税込換算・円）】');
    lines.push(
      '候補,種類,状態,比較対象,初期費用+機器,月額合計,1年目累計,3年目累計,5年目累計,10年目累計,解約・移行費(参考),評価点'
    );
    calcs.forEach((c) => {
      lines.push(
        [
          c.v.name,
          KIND_LABEL[c.v.kind],
          STATUS_META[c.v.status].label,
          c.v.included ? '○' : '×',
          Math.round(c.upfront),
          Math.round(c.monthly),
          Math.round(c.series[1]),
          Math.round(c.series[3]),
          Math.round(c.series[5]),
          Math.round(c.series[10]),
          Math.round(c.v.exitFee * taxFactor),
          c.score === null ? '未評価' : Math.round(c.score),
        ]
          .map(csvCell)
          .join(',')
      );
    });
    lines.push('');
    lines.push('【オプション】');
    lines.push('候補,オプション,導入する,初期費用,月額');
    vendors.forEach((v) =>
      v.options.forEach((o) =>
        lines.push([v.name, o.label, o.enabled ? '○' : '×', o.initial, o.monthly].map(csvCell).join(','))
      )
    );
    lines.push('');
    lines.push('【評価（5点満点・0は未評価）】');
    lines.push(['候補', ...criteria.map((c) => `${c.label}（重要度${c.weight}）`)].map(csvCell).join(','));
    vendors.forEach((v) => lines.push([v.name, ...criteria.map((c) => v.ratings[c.id] ?? 0)].map(csvCell).join(',')));
    lines.push('');
    lines.push('【メモ】');
    lines.push('候補,良い点,気になる点,メモ');
    vendors.forEach((v) => lines.push([v.name, v.pros, v.cons, v.memo].map(csvCell).join(',')));
    download('emr-compare.csv', '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8;');
  };

  if (!loaded) {
    return (
      <div className="ec-page">
        <style>{css}</style>
        <p style={{ padding: 24 }}>読み込み中…</p>
      </div>
    );
  }

  const lineSeries = active.map((c) => ({
    id: c.v.id,
    name: c.v.name,
    color: c.color,
    values: c.series.slice(0, H + 1),
    best: cheapestH?.v.id === c.v.id,
  }));

  return (
    <div className="ec-page">
      <style>{css}</style>

      <header className="top">
        <div>
          <h1>電子カルテ・予約システム 導入比較＆年間ランニングコスト計算機</h1>
          <p className="lead">
            候補システムの初期費用・月額・オプション料を入れると、1年目・3年目・5年目の累計コストを自動で計算します。
            月額の積み重ねや値上げなど、見落としやすい出費を早い段階から見える化できます。
          </p>
        </div>
        <div className="top-links">
          <Link href="/simulator" className="back">収支シミュレーター →</Link>
          <Link href="/" className="back">← ホームに戻る</Link>
        </div>
      </header>

      {/* ============ 共通設定 ============ */}
      <section className="panel settings">
        <label className="field">
          <span>金額の入力方法</span>
          <select
            value={settings.taxMode}
            onChange={(e) =>
              setState((s) => ({ ...s, settings: { ...s.settings, taxMode: e.target.value === 'excl' ? 'excl' : 'incl' } }))
            }
          >
            <option value="incl">税込で入力している</option>
            <option value="excl">税抜で入力している（税10%を加算して計算）</option>
          </select>
        </label>
        <div className="field">
          <span>年間の値上げ想定：{settings.priceUp}%</span>
          <input
            type="range"
            min={0}
            max={15}
            step={0.5}
            value={settings.priceUp}
            onChange={(e) =>
              setState((s) => ({ ...s, settings: { ...s.settings, priceUp: Number(e.target.value) } }))
            }
          />
          <small>月額の費用だけに、毎年この割合で上乗せして計算します。</small>
        </div>
        <label className="field">
          <span>グラフ・内訳に使う期間</span>
          <select
            value={settings.horizon}
            onChange={(e) =>
              setState((s) => ({ ...s, settings: { ...s.settings, horizon: Number(e.target.value) } }))
            }
          >
            {HORIZONS.map((h) => (
              <option key={h} value={h}>
                {h}年間
              </option>
            ))}
          </select>
        </label>
        <div className="btn-row">
          <button className="btn" onClick={exportCsv}>CSV出力</button>
          <button className="btn" onClick={exportJson}>バックアップ保存</button>
          <label className="btn file-btn">
            バックアップ読込
            <input type="file" accept="application/json,.json" onChange={onImport} />
          </label>
          <button className="btn btn-danger" onClick={resetSample}>サンプルに戻す</button>
        </div>
      </section>

      {/* ============ タブ ============ */}
      <nav className="tabs">
        {(
          [
            ['compare', 'コスト比較（表・グラフ）'],
            ['cards', '評価カード'],
            ['edit', '候補の登録・編集'],
          ] as [TabKey, string][]
        ).map(([k, label]) => (
          <button key={k} className={`tab ${tab === k ? 'tab-on' : ''}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
        <button className="btn btn-primary tab-add" onClick={addVendor}>＋ 候補を追加</button>
      </nav>

      {/* ============ コスト比較 ============ */}
      {tab === 'compare' && (
        <>
          {active.length === 0 ? (
            <section className="panel">
              <p className="desc">比較に含める候補がありません。「候補の登録・編集」タブで、候補を追加してください。</p>
            </section>
          ) : (
            <>
              <section className="kpis">
                <div className="kpi kpi-good">
                  <div className="kpi-title">{H}年間で最も安い候補</div>
                  <div className="kpi-value">{cheapestH?.v.name}</div>
                  <div className="kpi-sub">累計 {cheapestH ? man(cheapestH.totalH) : ''}</div>
                </div>
                <div className="kpi">
                  <div className="kpi-title">評価がいちばん高い候補</div>
                  <div className="kpi-value">{topScore ? topScore.v.name : '未評価'}</div>
                  <div className="kpi-sub">{topScore && topScore.score !== null ? `${Math.round(topScore.score)}点 / 100点` : '評価カードで入力できます'}</div>
                </div>
                <div className="kpi">
                  <div className="kpi-title">{H}年間の最安と最高の差</div>
                  <div className="kpi-value">{cheapestH && priciestH ? man(priciestH.totalH - cheapestH.totalH) : '—'}</div>
                  <div className="kpi-sub">{priciestH ? `最高は ${priciestH.v.name}` : ''}</div>
                </div>
                <div className="kpi">
                  <div className="kpi-title">最安候補の月額合計</div>
                  <div className="kpi-value">{cheapestH ? yen(cheapestH.monthly) : '—'}</div>
                  <div className="kpi-sub">オプション・保守込み（1年目の単価）</div>
                </div>
              </section>

              <section className="panel">
                <h2>気づいておきたいこと</h2>
                {leaderText && <div className="note note-info">{leaderText}</div>}
                {active
                  .filter((c) => c.monthlyBase > 0 && c.monthlyOptions / c.monthlyBase >= 0.2)
                  .map((c) => (
                    <div key={c.v.id} className="note note-warn">
                      {c.v.name}：オプション料が基本料より {Math.round((c.monthlyOptions / c.monthlyBase) * 100)}% 上乗せされ、
                      実際の月額は {yen(c.monthly)} になります（基本料のみだと {yen(c.monthlyBase)}）。
                    </div>
                  ))}
                {priceUpImpact && priceUpImpact.diff > 0 && (
                  <div className="note note-warn">
                    年{settings.priceUp}%の値上げを見込むと、{H}年間では、{priceUpImpact.name} がいちばん増えます（値上げなしと比べて +
                    {man(priceUpImpact.diff)}）。
                  </div>
                )}
                <div className="note note-info">
                  解約・乗り換え時にかかる費用は、累計には含めていません。候補ごとの目安は、表の右端か評価カードで確認できます。
                </div>
              </section>

              <section className="panel">
                <h2>① コスト比較表（税込換算）</h2>
                <p className="desc">緑のセルがその列でいちばん安い候補です。累計は、導入時の費用と毎月の費用の合計です。</p>
                <div className="table-wrap">
                  <table className="ec-table">
                    <thead>
                      <tr>
                        <th>候補</th>
                        <th>初期費用＋機器</th>
                        <th>月額合計</th>
                        <th>1年目の累計</th>
                        <th>3年目の累計</th>
                        <th>5年目の累計</th>
                        <th>{H}年間の月平均</th>
                        <th>最安との差（{H}年）</th>
                        <th>解約・移行費</th>
                      </tr>
                    </thead>
                    <tbody>
                      {active.map((c) => (
                        <tr key={c.v.id}>
                          <th className="row-head">
                            <span className="dot" style={{ background: c.color }} />
                            {c.v.name}
                            <div className="row-sub">
                              {KIND_LABEL[c.v.kind]}・<StatusChip status={c.v.status} />
                            </div>
                          </th>
                          <td>{yen(c.upfront)}</td>
                          <td>{yen(c.monthly)}</td>
                          <td className={c.y1 === best1 ? 'best' : ''}>{yen(c.y1)}</td>
                          <td className={c.y3 === best3 ? 'best' : ''}>{yen(c.y3)}</td>
                          <td className={c.y5 === best5 ? 'best' : ''}>{yen(c.y5)}</td>
                          <td>{yen(c.totalH / (H * 12))}</td>
                          <td>{cheapestH && c.v.id === cheapestH.v.id ? '最安' : `+${man(c.totalH - (cheapestH?.totalH ?? 0))}`}</td>
                          <td>{c.v.exitFee > 0 ? yen(c.v.exitFee * taxFactor) : 'なし'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel">
                <h2>② 累計コストの推移（{H}年間）</h2>
                <p className="desc">線が交わるところが、安い候補が入れ替わるタイミングです。太い線が、{H}年間でいちばん安い候補です。</p>
                <LineChart series={lineSeries} horizon={H} />
                <div className="legend">
                  {active.map((c) => (
                    <span key={c.v.id} className="legend-item">
                      <span className="dot" style={{ background: c.color }} />
                      {c.v.name}
                    </span>
                  ))}
                </div>
              </section>

              <section className="panel">
                <h2>③ {H}年間の費用の内訳</h2>
                <p className="desc">どの費用が重いかが分かります。初期費用が重い候補、月額が積み重なる候補を見分けられます。</p>
                <StackedBars
                  rows={active.map((c) => ({ id: c.v.id, name: c.v.name, parts: c.partsH, total: c.totalH }))}
                />
                <div className="legend">
                  {PART_META.map((p) => (
                    <span key={p.key} className="legend-item">
                      <span className="dot" style={{ background: p.color }} />
                      {p.label}
                    </span>
                  ))}
                </div>
              </section>

              <section className="panel">
                <h2>④ コスト × 評価マップ（{H}年間）</h2>
                <p className="desc">左上にあるほど、安くて評価が高い候補です。評価は「評価カード」「候補の登録・編集」で入力できます。</p>
                {scored.length === 0 ? (
                  <p className="desc">評価が入力された候補がありません。</p>
                ) : (
                  <Scatter
                    points={scored.map((c) => ({
                      id: c.v.id,
                      name: c.v.name,
                      color: c.color,
                      x: c.totalH,
                      y: c.score ?? 0,
                    }))}
                  />
                )}
              </section>

              <section className="panel">
                <details>
                  <summary className="summary">年ごとの累計コスト（1〜10年）を見る</summary>
                  <div className="table-wrap">
                    <table className="ec-table">
                      <thead>
                        <tr>
                          <th>候補</th>
                          {Array.from({ length: MAX_YEARS }).map((_, i) => (
                            <th key={i}>{i + 1}年目</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {active.map((c) => (
                          <tr key={c.v.id}>
                            <th className="row-head">
                              <span className="dot" style={{ background: c.color }} />
                              {c.v.name}
                            </th>
                            {Array.from({ length: MAX_YEARS }).map((_, i) => {
                              const y = i + 1;
                              const min = Math.min(...active.map((x) => x.series[y]));
                              return (
                                <td key={y} className={c.series[y] === min ? 'best' : ''}>
                                  {man(c.series[y])}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </section>
            </>
          )}
        </>
      )}

      {/* ============ 評価カード ============ */}
      {tab === 'cards' && (
        <>
          {active.length === 0 ? (
            <section className="panel">
              <p className="desc">比較に含める候補がありません。</p>
            </section>
          ) : (
            <>
              <section className="panel">
                <h2>評価の一覧表</h2>
                <p className="desc">★は5点満点です。緑のセルは、その項目でいちばん評価が高い候補です。重要度が高い項目ほど、総合評価に強く効きます。</p>
                <div className="table-wrap">
                  <table className="ec-table">
                    <thead>
                      <tr>
                        <th>評価項目（重要度）</th>
                        {active.map((c) => (
                          <th key={c.v.id}>
                            <span className="dot" style={{ background: c.color }} />
                            {c.v.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {criteria.map((cr) => {
                        const max = Math.max(...active.map((c) => c.v.ratings[cr.id] ?? 0));
                        return (
                          <tr key={cr.id}>
                            <th className="row-head">
                              {cr.label}
                              <div className="row-sub">重要度 {'●'.repeat(cr.weight)}</div>
                            </th>
                            {active.map((c) => {
                              const r = c.v.ratings[cr.id] ?? 0;
                              return (
                                <td key={c.v.id} className={r > 0 && r === max ? 'best' : ''}>
                                  <Stars value={r} />
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                      <tr>
                        <th className="row-head">総合評価（100点満点）</th>
                        {active.map((c) => (
                          <td key={c.v.id} className={topScore && topScore.v.id === c.v.id ? 'best' : ''}>
                            <b>{c.score === null ? '未評価' : `${Math.round(c.score)}点`}</b>
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <th className="row-head">{H}年間の累計コスト</th>
                        {active.map((c) => (
                          <td key={c.v.id} className={cheapestH && cheapestH.v.id === c.v.id ? 'best' : ''}>
                            <b>{man(c.totalH)}</b>
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="cards">
                {active.map((c) => (
                  <section key={c.v.id} className="vcard" style={{ borderTopColor: c.color }}>
                    <div className="vcard-top">
                      <div>
                        <div className="vcard-name">{c.v.name}</div>
                        <div className="row-sub">{KIND_LABEL[c.v.kind]}</div>
                      </div>
                      <StatusChip status={c.v.status} />
                    </div>

                    <div className="vcard-cost">
                      <div>
                        <div className="kpi-title">{H}年間の累計</div>
                        <div className="vcard-big">{man(c.totalH)}</div>
                      </div>
                      <div>
                        <div className="kpi-title">月額合計</div>
                        <div className="vcard-big">{yen(c.monthly)}</div>
                      </div>
                    </div>
                    {cheapestH && cheapestH.v.id === c.v.id && <div className="badge-best">{H}年間で最安</div>}

                    <div className="vcard-section">
                      <div className="vcard-label">評価</div>
                      {criteria.map((cr) => (
                        <div key={cr.id} className="rate-row">
                          <span>{cr.label}</span>
                          <Stars value={c.v.ratings[cr.id] ?? 0} />
                        </div>
                      ))}
                      <div className="rate-total">
                        総合 {c.score === null ? '未評価' : `${Math.round(c.score)}点`}
                      </div>
                    </div>

                    {c.v.pros && (
                      <div className="vcard-section">
                        <div className="vcard-label pos">良い点</div>
                        <p className="vcard-text">{c.v.pros}</p>
                      </div>
                    )}
                    {c.v.cons && (
                      <div className="vcard-section">
                        <div className="vcard-label neg">気になる点</div>
                        <p className="vcard-text">{c.v.cons}</p>
                      </div>
                    )}
                    {c.v.memo && (
                      <div className="vcard-section">
                        <div className="vcard-label">メモ</div>
                        <p className="vcard-text">{c.v.memo}</p>
                      </div>
                    )}

                    <div className="vcard-section">
                      <div className="vcard-label">
                        確認チェック {c.checksDone} / {CHECKLIST.length}
                      </div>
                      <div className="pbar">
                        <div className="pbar-fill" style={{ width: `${(c.checksDone / CHECKLIST.length) * 100}%` }} />
                      </div>
                    </div>

                    <div className="vcard-section">
                      <div className="vcard-label">解約・乗り換え時の費用（参考）</div>
                      <p className="vcard-text">{c.v.exitFee > 0 ? yen(c.v.exitFee * taxFactor) : 'なし（または未確認）'}</p>
                    </div>

                    <button
                      className="btn btn-small"
                      onClick={() => {
                        setSelId(c.v.id);
                        setTab('edit');
                      }}
                    >
                      この候補を編集
                    </button>
                  </section>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {/* ============ 候補の登録・編集 ============ */}
      {tab === 'edit' && (
        <>
          <section className="panel">
            <h2>編集する候補</h2>
            <div className="filter-row">
              {vendors.map((v, i) => (
                <button
                  key={v.id}
                  className={`chip ${sel && sel.id === v.id ? 'chip-on' : ''}`}
                  style={sel && sel.id === v.id ? undefined : { borderColor: PALETTE[i % PALETTE.length] }}
                  onClick={() => setSelId(v.id)}
                >
                  {v.name}
                  {!v.included ? '（比較外）' : ''}
                </button>
              ))}
              <button className="chip" onClick={addVendor}>＋ 追加</button>
            </div>
          </section>

          {!sel && (
            <section className="panel">
              <p className="desc">候補がありません。「＋ 追加」から登録してください。</p>
            </section>
          )}

          {sel && (
            <>
              <section className="panel">
                <h2>① 基本情報</h2>
                <div className="form-grid">
                  <label className="field">
                    <span>候補の名前</span>
                    <input type="text" value={sel.name} onChange={(e) => updateVendor(sel.id, { name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>種類</span>
                    <select value={sel.kind} onChange={(e) => updateVendor(sel.id, { kind: e.target.value as Kind })}>
                      {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>検討の状態</span>
                    <select value={sel.status} onChange={(e) => updateVendor(sel.id, { status: e.target.value as VStatus })}>
                      {STATUS_KEYS.map((k) => (
                        <option key={k} value={k}>
                          {STATUS_META[k].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="check-inline">
                    <input
                      type="checkbox"
                      checked={sel.included}
                      onChange={(e) => updateVendor(sel.id, { included: e.target.checked })}
                    />
                    比較の表・グラフに含める
                  </label>
                </div>
              </section>

              <section className="panel">
                <h2>② 費用（円）</h2>
                <div className="form-grid">
                  <label className="field">
                    <span>初期費用（導入・設定・研修など）</span>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={sel.initialFee}
                      onChange={(e) => updateVendor(sel.id, { initialFee: toNum(e.target.value) })}
                    />
                  </label>
                  <label className="field">
                    <span>月額基本料</span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={sel.monthlyFee}
                      onChange={(e) => updateVendor(sel.id, { monthlyFee: toNum(e.target.value) })}
                    />
                  </label>
                  <label className="field">
                    <span>保守・サポート費（月額）</span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={sel.supportFee}
                      onChange={(e) => updateVendor(sel.id, { supportFee: toNum(e.target.value) })}
                    />
                  </label>
                  <label className="field">
                    <span>端末・機器の費用（パソコン・サーバー・タブレットなど）</span>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={sel.hardwareFee}
                      onChange={(e) => updateVendor(sel.id, { hardwareFee: toNum(e.target.value) })}
                    />
                  </label>
                  <label className="field">
                    <span>機器の買い替え年数（0は買い替えなし）</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={sel.hardwareLife}
                      onChange={(e) => updateVendor(sel.id, { hardwareLife: Math.max(0, Math.floor(Number(e.target.value)) || 0) })}
                    />
                  </label>
                  <label className="field">
                    <span>解約・乗り換え時の費用（参考・累計には含めません）</span>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={sel.exitFee}
                      onChange={(e) => updateVendor(sel.id, { exitFee: toNum(e.target.value) })}
                    />
                  </label>
                </div>
              </section>

              <section className="panel">
                <h2>③ オプション料</h2>
                <p className="desc">導入する想定のオプションにチェックを入れます。チェックを外すと、計算から外れます。</p>
                {sel.options.length === 0 && <p className="desc">オプションはまだありません。</p>}
                {sel.options.map((o) => (
                  <div key={o.id} className="opt-row">
                    <label className="check-inline">
                      <input
                        type="checkbox"
                        checked={o.enabled}
                        onChange={(e) => updateOption(sel.id, o.id, { enabled: e.target.checked })}
                      />
                      導入
                    </label>
                    <label className="field">
                      <span>名称</span>
                      <input type="text" value={o.label} onChange={(e) => updateOption(sel.id, o.id, { label: e.target.value })} />
                    </label>
                    <label className="field">
                      <span>初期費用</span>
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        value={o.initial}
                        onChange={(e) => updateOption(sel.id, o.id, { initial: toNum(e.target.value) })}
                      />
                    </label>
                    <label className="field">
                      <span>月額</span>
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={o.monthly}
                        onChange={(e) => updateOption(sel.id, o.id, { monthly: toNum(e.target.value) })}
                      />
                    </label>
                    <button className="btn btn-danger" onClick={() => deleteOption(sel.id, o.id)}>削除</button>
                  </div>
                ))}
                <div className="btn-row left">
                  <select value={optPreset} onChange={(e) => setOptPreset(e.target.value)} className="inline-select">
                    {OPTION_PRESETS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <button className="btn btn-primary" onClick={() => addOption(sel.id)}>＋ オプションを追加</button>
                </div>
              </section>

              {selCalc && (
                <section className="kpis">
                  <div className="kpi">
                    <div className="kpi-title">1年目の累計</div>
                    <div className="kpi-value">{man(selCalc.y1)}</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-title">3年目の累計</div>
                    <div className="kpi-value">{man(selCalc.y3)}</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-title">5年目の累計</div>
                    <div className="kpi-value">{man(selCalc.y5)}</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-title">月額合計（税込換算）</div>
                    <div className="kpi-value">{yen(selCalc.monthly)}</div>
                    <div className="kpi-sub">
                      基本 {yen(selCalc.monthlyBase)}・オプション {yen(selCalc.monthlyOptions)}・保守 {yen(selCalc.monthlySupport)}
                    </div>
                  </div>
                </section>
              )}

              <section className="panel">
                <h2>④ 評価（5点満点）</h2>
                <p className="desc">★をタップして入力します。同じ★をもう一度タップするか「クリア」で、未評価に戻ります。</p>
                {criteria.map((cr) => (
                  <div key={cr.id} className="rate-edit">
                    <div className="rate-label">
                      {cr.label}
                      <span className="row-sub"> 重要度 {'●'.repeat(cr.weight)}</span>
                    </div>
                    <StarInput value={sel.ratings[cr.id] ?? 0} onChange={(v) => setRating(sel.id, cr.id, v)} />
                  </div>
                ))}
              </section>

              <section className="panel">
                <h2>⑤ 評価メモ</h2>
                <div className="form-grid">
                  <label className="field wide">
                    <span>良い点</span>
                    <textarea rows={3} value={sel.pros} onChange={(e) => updateVendor(sel.id, { pros: e.target.value })} />
                  </label>
                  <label className="field wide">
                    <span>気になる点</span>
                    <textarea rows={3} value={sel.cons} onChange={(e) => updateVendor(sel.id, { cons: e.target.value })} />
                  </label>
                  <label className="field wide">
                    <span>メモ（担当者名・見積りの有効期限・質問したいことなど）</span>
                    <textarea rows={3} value={sel.memo} onChange={(e) => updateVendor(sel.id, { memo: e.target.value })} />
                  </label>
                </div>
              </section>

              <section className="panel">
                <h2>⑥ 契約前の確認チェック</h2>
                <p className="desc">お金が後から漏れやすいポイントです。確認できたらチェックを入れてください。</p>
                {CHECKLIST.map((item) => (
                  <label key={item.id} className="check-line">
                    <input
                      type="checkbox"
                      checked={sel.checks[item.id] === true}
                      onChange={(e) => setCheck(sel.id, item.id, e.target.checked)}
                    />
                    {item.label}
                  </label>
                ))}
              </section>

              <section className="panel">
                <div className="btn-row left">
                  <button className="btn" onClick={() => duplicateVendor(sel)}>この候補を複製</button>
                  <button className="btn btn-danger" onClick={() => deleteVendor(sel)}>この候補を削除</button>
                </div>
              </section>
            </>
          )}

          <section className="panel">
            <h2>評価項目の設定</h2>
            <p className="desc">重要度（1〜3）が高い項目ほど、総合評価に強く反映されます。自院で大事にしたい観点に変更できます。</p>
            {criteria.map((cr) => (
              <div key={cr.id} className="crit-row">
                <label className="field">
                  <span>項目名</span>
                  <input type="text" value={cr.label} onChange={(e) => updateCriterion(cr.id, { label: e.target.value })} />
                </label>
                <label className="field">
                  <span>重要度</span>
                  <select value={cr.weight} onChange={(e) => updateCriterion(cr.id, { weight: Number(e.target.value) })}>
                    <option value={1}>1（低）</option>
                    <option value={2}>2（ふつう）</option>
                    <option value={3}>3（高）</option>
                  </select>
                </label>
                <button className="btn btn-danger" onClick={() => deleteCriterion(cr.id)}>削除</button>
              </div>
            ))}
            <div className="btn-row left">
              <button className="btn btn-primary" onClick={addCriterion}>＋ 評価項目を追加</button>
            </div>
          </section>
        </>
      )}

      <p className="foot">
        ※ サンプルの金額・評価はすべて仮の数字です。実際の見積書の内容に書き換えてください。計算は簡易モデルで、
        値上げ・買い替え・税率などは設定した前提で試算しています。契約条件や最新の価格は、必ず各社に確認してください。
        入力内容は、このブラウザの中にだけ自動保存されます（別の端末とは共有されません）。
      </p>
    </div>
  );
}

/* =========================================================
   スタイル
   ========================================================= */
const css = `
  .ec-page {
    min-height: 100vh;
    background: #f3f6f8;
    color: #1f2937;
    padding: 20px 16px 60px;
    font-family: -apple-system, BlinkMacSystemFont, "Hiragino Kaku Gothic ProN", "Hiragino Sans", Meiryo, "Segoe UI", sans-serif;
  }
  .ec-page > * { max-width: 1240px; margin-left: auto; margin-right: auto; }
  .ec-page .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 14px; }
  .ec-page .top h1 { font-size: 22px; margin: 0 0 6px; color: #0f766e; line-height: 1.4; }
  .ec-page .lead { margin: 0; font-size: 13px; color: #4b5563; line-height: 1.6; max-width: 760px; }
  .ec-page .top-links { display: flex; gap: 8px; flex-wrap: wrap; }
  .ec-page .back { font-size: 13px; color: #0f766e; text-decoration: none; border: 1px solid #99f6e4; padding: 6px 12px; border-radius: 999px; background: #fff; white-space: nowrap; }
  .ec-page .back:hover { background: #f0fdfa; }

  .ec-page .panel { background: #fff; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.07); margin-bottom: 16px; }
  .ec-page .panel h2 { font-size: 16px; margin: 0 0 6px; color: #0f172a; }
  .ec-page .desc { font-size: 12.5px; color: #6b7280; margin: 2px 0 10px; line-height: 1.6; }

  .ec-page .settings { display: grid; grid-template-columns: 1.2fr 1.2fr 0.8fr; gap: 14px; align-items: start; }
  .ec-page .settings .btn-row { grid-column: 1 / -1; }
  @media (max-width: 900px) { .ec-page .settings { grid-template-columns: 1fr; } }

  .ec-page .field { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: #374151; }
  .ec-page .field > span { font-weight: 600; }
  .ec-page .field small { color: #9ca3af; }
  .ec-page .field input[type=text], .ec-page .field input[type=number], .ec-page .field select, .ec-page .field textarea,
  .ec-page .inline-select {
    border: 1px solid #d1d5db; border-radius: 8px; padding: 8px 10px; font-size: 14px; background: #fff; font-family: inherit; width: 100%; box-sizing: border-box;
  }
  .ec-page .inline-select { width: auto; min-width: 200px; }
  .ec-page .field input[type=range] { width: 100%; accent-color: #0d9488; }

  .ec-page .btn-row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; align-items: center; }
  .ec-page .btn-row.left { justify-content: flex-start; margin-top: 10px; }
  .ec-page .btn { border: 1px solid #d1d5db; background: #fff; color: #374151; padding: 8px 14px; border-radius: 8px; font-size: 13px; cursor: pointer; font-family: inherit; }
  .ec-page .btn:hover { background: #f9fafb; }
  .ec-page .btn-primary { background: #0d9488; border-color: #0d9488; color: #fff; }
  .ec-page .btn-primary:hover { background: #0f766e; }
  .ec-page .btn-danger { color: #b91c1c; border-color: #fecaca; }
  .ec-page .btn-danger:hover { background: #fef2f2; }
  .ec-page .btn-small { padding: 6px 14px; font-size: 12.5px; margin-top: 12px; }
  .ec-page .file-btn { position: relative; overflow: hidden; display: inline-block; }
  .ec-page .file-btn input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }

  .ec-page .tabs { display: flex; gap: 6px; margin-bottom: 14px; overflow-x: auto; align-items: center; padding-bottom: 2px; }
  .ec-page .tab { border: 1px solid #d1d5db; background: #fff; border-radius: 999px; padding: 8px 16px; font-size: 13.5px; cursor: pointer; white-space: nowrap; font-family: inherit; color: #374151; }
  .ec-page .tab-on { background: #0f766e; color: #fff; border-color: #0f766e; font-weight: 700; }
  .ec-page .tab-add { margin-left: auto; white-space: nowrap; }

  .ec-page .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .ec-page .kpi { background: #fff; border-radius: 12px; padding: 12px 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.07); border-left: 4px solid #cbd5e1; }
  .ec-page .kpi-good { border-left-color: #10b981; }
  .ec-page .kpi-title { font-size: 11.5px; color: #6b7280; }
  .ec-page .kpi-value { font-size: 21px; font-weight: 800; margin-top: 2px; color: #0f172a; word-break: break-all; }
  .ec-page .kpi-sub { font-size: 11px; color: #9ca3af; margin-top: 2px; }

  .ec-page .note { padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-top: 8px; line-height: 1.7; }
  .ec-page .note-info { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; }
  .ec-page .note-warn { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }

  .ec-page .table-wrap { overflow-x: auto; }
  .ec-page .ec-table { border-collapse: collapse; width: 100%; font-size: 13px; min-width: 720px; }
  .ec-page .ec-table th, .ec-page .ec-table td { border-bottom: 1px solid #eef2f7; padding: 10px 10px; text-align: right; white-space: nowrap; }
  .ec-page .ec-table thead th { background: #f8fafc; color: #475569; font-size: 12px; text-align: right; }
  .ec-page .ec-table thead th:first-child, .ec-page .ec-table .row-head { text-align: left; }
  .ec-page .row-head { font-weight: 700; background: #fff; }
  .ec-page .row-sub { font-size: 11px; color: #9ca3af; font-weight: 400; margin-top: 2px; }
  .ec-page .best { background: #d1fae5; font-weight: 800; color: #065f46; }

  .ec-page .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; flex-shrink: 0; }
  .ec-page .chip-status { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }

  .ec-page .chart { width: 100%; height: auto; display: block; }
  .ec-page .legend { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 10px; font-size: 12px; color: #4b5563; }
  .ec-page .legend-item { display: inline-flex; align-items: center; }

  .ec-page .summary { cursor: pointer; font-weight: 700; font-size: 14px; margin-bottom: 8px; }

  .ec-page .stars { color: #f59e0b; letter-spacing: 1px; font-size: 15px; }
  .ec-page .stars-off { color: #e5e7eb; }
  .ec-page .stars-none { color: #9ca3af; font-size: 12px; }

  .ec-page .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 14px; }
  .ec-page .vcard { background: #fff; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.07); border-top: 5px solid #0d9488; }
  .ec-page .vcard-top { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
  .ec-page .vcard-name { font-size: 17px; font-weight: 800; }
  .ec-page .vcard-cost { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0 6px; }
  .ec-page .vcard-big { font-size: 19px; font-weight: 800; }
  .ec-page .badge-best { display: inline-block; background: #d1fae5; color: #065f46; font-size: 11.5px; font-weight: 800; padding: 2px 10px; border-radius: 999px; margin-bottom: 4px; }
  .ec-page .vcard-section { margin-top: 12px; padding-top: 10px; border-top: 1px dashed #e5e7eb; }
  .ec-page .vcard-label { font-size: 12px; font-weight: 800; color: #475569; margin-bottom: 4px; }
  .ec-page .vcard-label.pos { color: #059669; }
  .ec-page .vcard-label.neg { color: #dc2626; }
  .ec-page .vcard-text { font-size: 13px; color: #374151; line-height: 1.7; margin: 0; white-space: pre-wrap; word-break: break-word; }
  .ec-page .rate-row { display: flex; justify-content: space-between; gap: 8px; align-items: center; font-size: 12.5px; padding: 3px 0; }
  .ec-page .rate-total { text-align: right; font-weight: 800; margin-top: 4px; }
  .ec-page .pbar { background: #e5e7eb; height: 10px; border-radius: 6px; overflow: hidden; }
  .ec-page .pbar-fill { height: 100%; background: #0d9488; border-radius: 6px; }

  .ec-page .filter-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .ec-page .chip { border: 1px solid #d1d5db; background: #fff; border-radius: 999px; padding: 6px 14px; font-size: 13px; cursor: pointer; font-family: inherit; color: #374151; }
  .ec-page .chip-on { background: #0f766e; border-color: #0f766e; color: #fff; font-weight: 700; }

  .ec-page .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: end; }
  @media (max-width: 700px) { .ec-page .form-grid { grid-template-columns: 1fr; } }
  .ec-page .wide { grid-column: 1 / -1; }
  .ec-page .check-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
  .ec-page .check-line { display: flex; align-items: center; gap: 8px; padding: 8px 0; font-size: 13.5px; border-bottom: 1px solid #f1f5f9; cursor: pointer; }

  .ec-page .opt-row { display: grid; grid-template-columns: 70px 2fr 1fr 1fr auto; gap: 10px; align-items: end; padding: 10px; border: 1px solid #e5e7eb; border-radius: 10px; margin-bottom: 8px; background: #fafafa; }
  @media (max-width: 800px) { .ec-page .opt-row { grid-template-columns: 1fr 1fr; } }
  .ec-page .crit-row { display: grid; grid-template-columns: 3fr 1fr auto; gap: 10px; align-items: end; margin-bottom: 8px; }
  @media (max-width: 700px) { .ec-page .crit-row { grid-template-columns: 1fr 1fr; } }

  .ec-page .rate-edit { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 0; border-bottom: 1px solid #f1f5f9; }
  .ec-page .rate-label { font-size: 13.5px; font-weight: 600; }
  .ec-page .star-input { display: flex; align-items: center; gap: 2px; }
  .ec-page .star-btn { background: none; border: none; font-size: 28px; line-height: 1; color: #e5e7eb; cursor: pointer; padding: 2px 3px; }
  .ec-page .star-on { color: #f59e0b; }
  .ec-page .star-clear { background: none; border: none; color: #6b7280; font-size: 12px; cursor: pointer; text-decoration: underline; margin-left: 6px; }

  .ec-page .foot { font-size: 11.5px; color: #9ca3af; line-height: 1.7; padding: 0 4px; }
`;