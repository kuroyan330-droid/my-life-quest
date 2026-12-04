'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';

/* =========================================================
   型定義
   ========================================================= */
type CategoryKey =
  | 'plan'
  | 'fund'
  | 'site'
  | 'equip'
  | 'permit'
  | 'staff'
  | 'clinical'
  | 'promo'
  | 'milestone'
  | 'cash';

type PayKind = 'out' | 'in';

type Payment = {
  id: string;
  label: string;
  monthsBefore: number; // 開業の何ヶ月前か（0=開業月、マイナス=開業後）
  amount: number; // 1回あたりの金額
  repeat: number; // 毎月の繰り返し回数（1=単発）
  kind: PayKind; // out=支出 / in=入金
  paidCount: number; // 支払い（入金）済みの回数
};

type Task = {
  id: string;
  title: string;
  category: CategoryKey;
  startBefore: number; // 開始：開業の何ヶ月前
  endBefore: number; // 終了：開業の何ヶ月前
  progress: number; // 0-100
  note: string;
  payments: Payment[];
};

type AppState = {
  openDate: string; // YYYY-MM-DD
  ownFunds: number;
  tasks: Task[];
};

type Status = 'done' | 'overdue' | 'behind' | 'ontrack' | 'upcoming';
type TabKey = 'dashboard' | 'gantt' | 'phases' | 'cash';

type TaskView = Task & {
  sb: number;
  eb: number;
  startIdx: number;
  endIdx: number;
  duration: number;
  expected: number;
  status: Status;
  totalOut: number;
  totalIn: number;
};

type Inst = {
  key: string;
  taskId: string;
  taskTitle: string;
  paymentId: string;
  label: string;
  idx: number;
  amount: number;
  kind: PayKind;
  r: number;
  rep: number;
  paid: boolean;
};

type CashMonth = {
  idx: number;
  out: number;
  inn: number;
  net: number;
  balance: number;
  items: Inst[];
};

type TodayInfo = { idx: number; frac: number; date: Date };

/* =========================================================
   定数
   ========================================================= */
const STORAGE_KEY = 'clinic-roadmap-v1';

const CATEGORIES: Record<CategoryKey, { label: string; color: string }> = {
  plan: { label: '計画・専門家', color: '#6366f1' },
  fund: { label: '資金調達', color: '#0d9488' },
  site: { label: '物件・内装', color: '#f59e0b' },
  equip: { label: '医療機器・IT・備品', color: '#3b82f6' },
  permit: { label: '許認可・届出', color: '#ef4444' },
  staff: { label: '人材', color: '#ec4899' },
  clinical: { label: '診療・自費メニュー', color: '#8b5cf6' },
  promo: { label: '集患・広報', color: '#06b6d4' },
  milestone: { label: 'マイルストーン', color: '#111827' },
  cash: { label: '運転資金', color: '#64748b' },
};
const CATEGORY_KEYS = Object.keys(CATEGORIES) as CategoryKey[];

const STATUS_META: Record<Status, { label: string; color: string; bg: string }> = {
  done: { label: '完了', color: '#059669', bg: '#d1fae5' },
  overdue: { label: '期限超過', color: '#dc2626', bg: '#fee2e2' },
  behind: { label: '遅れ気味', color: '#d97706', bg: '#fef3c7' },
  ontrack: { label: '順調', color: '#2563eb', bg: '#dbeafe' },
  upcoming: { label: '開始前', color: '#6b7280', bg: '#f3f4f6' },
};

const BANDS: { key: string; label: string; sub: string; min: number; max: number }[] = [
  { key: 'b1', label: '5年前〜3年前', sub: '構想・資金づくり', min: 37, max: 60 },
  { key: 'b2', label: '3年前〜2年前', sub: 'エリア・専門家・事業計画', min: 25, max: 36 },
  { key: 'b3', label: '2年前〜1年半前', sub: '物件選定', min: 19, max: 24 },
  { key: 'b4', label: '1年半前〜1年前', sub: '資金調達・診療設計', min: 13, max: 18 },
  { key: 'b5', label: '1年前〜半年前', sub: '設計・工事・機器', min: 7, max: 12 },
  { key: 'b6', label: '半年前〜3ヶ月前', sub: '許認可・採用', min: 3, max: 6 },
  { key: 'b7', label: '2〜1ヶ月前', sub: '開院準備の追い込み', min: 1, max: 2 },
  { key: 'b8', label: '開業月〜開業後', sub: 'Xデーと運転資金', min: -999, max: 0 },
];

/* =========================================================
   テンプレート
   ========================================================= */
const pay = (
  id: string,
  label: string,
  monthsBefore: number,
  amount: number,
  kind: PayKind = 'out',
  repeat = 1
): Payment => ({ id, label, monthsBefore, amount, repeat, kind, paidCount: 0 });

const tk = (
  id: string,
  title: string,
  category: CategoryKey,
  startBefore: number,
  endBefore: number,
  note: string,
  payments: Payment[] = []
): Task => ({ id, title, category, startBefore, endBefore, progress: 0, note, payments });

function buildTemplate(): AppState {
  const tasks: Task[] = [
    tk(
      't01',
      '開業コンセプト・診療方針の策定',
      'plan',
      60,
      54,
      '統合医療×心療内科の診療方針、対象となる患者像、保険診療と自費診療の役割分担の骨子を固める。'
    ),
    tk(
      't02',
      '臨床経験・研修・資格の整備',
      'clinical',
      60,
      24,
      '栄養療法・心身医学・カウンセリングなど、開業後の自費メニューに必要な研修や資格を計画的に取得する。',
      [
        pay('p0201', '研修・学会・資格取得費（年次）', 48, 300000),
        pay('p0202', '研修・学会・資格取得費（年次）', 36, 300000),
        pay('p0203', '研修・学会・資格取得費（年次）', 24, 300000),
      ]
    ),
    tk('t03', '自己資金の形成（貯蓄計画）', 'fund', 60, 12, '毎月の積立額と目標額を決めて、開業までに用意できる自己資金を見える化する。'),
    tk(
      't04',
      '事業計画の骨子・収支計画づくり',
      'plan',
      54,
      42,
      '収支・損益分岐点シミュレーター（/simulator）の数字を事業計画に反映する。'
    ),
    tk(
      't05',
      '開業エリア選定・診療圏調査',
      'site',
      30,
      21,
      '人口構成、競合クリニック、交通アクセス、心療内科や自費診療の需要を調べて候補エリアを絞る。',
      [pay('p0501', '診療圏調査・商圏データ費', 24, 200000)]
    ),
    tk(
      't06',
      '専門家の選定（税理士・社労士・医療コンサル・司法書士など）',
      'plan',
      30,
      18,
      '開業支援の実績がある専門家を比較し、顧問契約の範囲と費用を確認する。',
      [pay('p0601', '初期相談・顧問契約費', 18, 300000)]
    ),
    tk(
      't07',
      '物件選定・契約（1年半前）',
      'site',
      21,
      15,
      '診療科目に合う区画、賃料、内装の自由度、看板設置、駐車場や駅からの距離を比較して契約する。',
      [pay('p0701', '敷金・保証金・仲介手数料など', 15, 4000000)]
    ),
    tk(
      't08',
      '金融機関への相談・融資申込・実行',
      'fund',
      18,
      9,
      '日本政策金融公庫や民間銀行に事業計画を持ち込み、融資の時期と金額を確定する。',
      [
        pay('p0801', '融資実行（入金）', 9, 45000000, 'in'),
        pay('p0802', '融資手数料・保証料', 9, 900000),
      ]
    ),
    tk(
      't09',
      '自費診療メニュー・料金・同意書の設計',
      'clinical',
      14,
      6,
      '栄養療法・カウンセリング・サプリなどのメニューと価格を決める。医療広告ガイドライン、説明と同意、価格表示のルールを専門家に確認する。'
    ),
    tk(
      't10',
      '内装設計・施工業者の選定（1年前）',
      'site',
      12,
      9,
      '動線、プライバシー（心療内科は待合・防音が重要）、将来の増床を考えて設計し、複数社の見積りを比較する。',
      [
        pay('p1001', '設計契約金', 12, 750000),
        pay('p1002', '設計完了時の残金', 9, 750000),
      ]
    ),
    tk(
      't11',
      '医療機器の選定・見積比較（1年前）',
      'equip',
      12,
      6,
      '診療に必要な機器をリストアップし、新品・中古・リースを比較して発注する。',
      [
        pay('p1101', '発注金', 6, 4000000),
        pay('p1102', '納品時の残金', 2, 4000000),
      ]
    ),
    tk(
      't12',
      '電子カルテ・レセコン・予約システムの選定',
      'equip',
      9,
      2,
      '保険請求、自費の会計、オンライン予約や決済との連携を確認して決める。',
      [pay('p1201', '導入費用', 3, 1800000)]
    ),
    tk(
      't13',
      '仕入先・検査会社・サプリ等の契約',
      'clinical',
      9,
      3,
      '自費メニューで使う検査・サプリ・点滴などの仕入先と条件（最低ロット、支払サイト）を確認する。',
      [pay('p1301', '初期仕入', 2, 1000000)]
    ),
    tk(
      't14',
      '内装工事（施工）',
      'site',
      8,
      3,
      '着工から引き渡しまで。工事期間中も家賃が発生する場合は、そのぶんも資金計画に入れる。',
      [
        pay('p1401', '着手金', 8, 6000000),
        pay('p1402', '中間金', 5, 6000000),
        pay('p1403', '竣工時の残金', 3, 8000000),
        pay('p1404', '工事期間中の家賃', 8, 400000, 'out', 6),
      ]
    ),
    tk(
      't15',
      'ホームページ・ロゴ・予約導線の制作',
      'promo',
      8,
      2,
      '開業前から検索に出るよう、早めにドメインとページを用意する。広告表現のルールも確認する。',
      [
        pay('p1501', '制作の前金', 6, 500000),
        pay('p1502', '制作の残金', 2, 500000),
      ]
    ),
    tk(
      't16',
      '保健所・厚生局の事前相談（半年前）',
      'permit',
      6,
      4,
      '保健所には内装設計の前に相談しておくと手戻りを防げる。開設届・各種届出の要否や期限、保険医療機関の指定申請の締切は地域ごとに異なるため、管轄の保健所・地方厚生局で必ず確認する。'
    ),
    tk(
      't17',
      'スタッフ採用・求人開始（4ヶ月前）',
      'staff',
      4,
      1,
      '看護師・受付・心理士などの募集要項を作り、求人媒体や紹介会社に掲載する。面接と内定の時期を決める。',
      [pay('p1701', '求人広告費', 4, 400000)]
    ),
    tk(
      't18',
      '什器・備品・消耗品の調達',
      'equip',
      4,
      1,
      '待合室の家具、診察室の備品、衛生用品、事務用品をそろえる。',
      [pay('p1801', '什器・備品・消耗品', 2, 2000000)]
    ),
    tk(
      't19',
      '開設届・保険医療機関指定申請などの各種申請',
      'permit',
      3,
      0,
      '必要書類と提出期限を、保健所・地方厚生局・専門家と照らして確認し、漏れなく提出する。',
      [pay('p1901', '各種手数料・登録費用', 1, 200000)]
    ),
    tk(
      't20',
      'スタッフ研修・開院前リハーサル',
      'staff',
      2,
      0,
      '受付から会計までの流れ、電子カルテの操作、緊急時の対応を模擬患者で確認する。',
      [pay('p2001', '開院前の人件費', 1, 1200000)]
    ),
    tk(
      't21',
      '内覧会・地域へのあいさつ・広報',
      'promo',
      2,
      0,
      '近隣のクリニックや薬局、地域のコミュニティにあいさつし、内覧会の案内を出す。',
      [pay('p2101', '広告・内覧会の費用', 1, 600000)]
    ),
    tk('t22', '開業（Xデー）', 'milestone', 0, 0, '開院日。初日の流れと緊急連絡網を最終確認する。'),
    tk(
      't23',
      '開業後の運転資金・診療報酬の入金',
      'cash',
      0,
      -5,
      '保険診療の報酬は、診療月の約2か月後に入金されるのが一般的。開業直後は入金までの空白期間をカバーできる運転資金が必要。月間コストは収支シミュレーターの数値を参照する。',
      [
        pay('p2301', '運転費用（家賃・人件費・その他）', 0, 3100000, 'out', 6),
        pay('p2302', '自費売上の入金', 0, 500000, 'in', 6),
        pay('p2303', '保険診療報酬の入金', -2, 800000, 'in', 4),
      ]
    ),
  ];
  return { openDate: '2031-10-01', ownFunds: 15000000, tasks };
}

/* =========================================================
   ユーティリティ
   ========================================================= */
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const nf = (n: number) => Math.round(n).toLocaleString('ja-JP');
const yen = (n: number) => `${nf(n)}円`;
const man = (n: number) => `${(n / 10000).toLocaleString('ja-JP', { maximumFractionDigits: 1 })}万円`;
const num = (v: unknown, fb: number) => (typeof v === 'number' && isFinite(v) ? v : fb);

function parseYmd(s: string): { y: number; m: number; d: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return { y: 2031, m: 10, d: 1 };
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate();
const monthIdx = (y: number, m: number) => y * 12 + (m - 1);
const idxYear = (i: number) => Math.floor(i / 12);
const idxMonth = (i: number) => (i % 12) + 1;
const idxLabel = (i: number) => `${idxYear(i)}年${idxMonth(i)}月`;
const idxShort = (i: number) => `${idxYear(i)}/${idxMonth(i)}`;

function monthsText(n: number): string {
  if (n >= 12 && n % 12 === 0) return `${n / 12}年`;
  if (n > 12) return `${Math.floor(n / 12)}年${n % 12}ヶ月`;
  return `${n}ヶ月`;
}
function timingLabel(mb: number): string {
  if (mb > 0) return `${monthsText(mb)}前`;
  if (mb < 0) return `開業${monthsText(-mb)}後`;
  return '開業月';
}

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

function expectedOf(startIdx: number, endIdx: number, today: TodayInfo): number {
  const duration = endIdx - startIdx + 1;
  const pos = today.idx - startIdx + today.frac;
  return clamp((pos / duration) * 100, 0, 100);
}

function statusOf(progress: number, startIdx: number, endIdx: number, today: TodayInfo, expected: number): Status {
  if (progress >= 100) return 'done';
  if (today.idx > endIdx) return 'overdue';
  if (today.idx < startIdx) return 'upcoming';
  return progress + 15 < expected ? 'behind' : 'ontrack';
}

function countdownText(open: { y: number; m: number; d: number }, now: Date): { days: number; text: string } {
  const openDate = new Date(open.y, open.m - 1, open.d);
  const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((openDate.getTime() - todayDate.getTime()) / 86400000);
  if (days < 0) return { days, text: `開業日から${nf(-days)}日が経過` };
  let months = open.y * 12 + open.m - (now.getFullYear() * 12 + now.getMonth() + 1);
  if (open.d < now.getDate()) months -= 1;
  months = Math.max(0, months);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = years > 0 ? `${years}年${rest}ヶ月` : `${rest}ヶ月`;
  return { days, text: `あと${parts}（${nf(days)}日）` };
}

function buildInstallments(tasks: Task[], openIdx: number): Inst[] {
  const out: Inst[] = [];
  for (const t of tasks) {
    for (const p of t.payments) {
      const rep = Math.max(1, Math.floor(p.repeat) || 1);
      for (let r = 0; r < rep; r++) {
        out.push({
          key: `${t.id}-${p.id}-${r}`,
          taskId: t.id,
          taskTitle: t.title,
          paymentId: p.id,
          label: p.label,
          idx: openIdx - (p.monthsBefore - r),
          amount: p.amount,
          kind: p.kind,
          r,
          rep,
          paid: r < p.paidCount,
        });
      }
    }
  }
  return out.sort((a, b) => a.idx - b.idx);
}

function buildCash(insts: Inst[], ownFunds: number): CashMonth[] {
  if (insts.length === 0) return [];
  const idxs = insts.map((i) => i.idx);
  const min = Math.min(...idxs);
  const max = Math.max(...idxs);
  const map = new Map<number, Inst[]>();
  for (const i of insts) {
    const arr = map.get(i.idx) ?? [];
    arr.push(i);
    map.set(i.idx, arr);
  }
  const months: CashMonth[] = [];
  let bal = ownFunds;
  for (let idx = min; idx <= max; idx++) {
    const items = map.get(idx) ?? [];
    const out = items.filter((i) => i.kind === 'out').reduce((s, i) => s + i.amount, 0);
    const inn = items.filter((i) => i.kind === 'in').reduce((s, i) => s + i.amount, 0);
    bal += inn - out;
    months.push({ idx, out, inn, net: inn - out, balance: bal, items });
  }
  return months;
}

function sanitize(raw: unknown): AppState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.openDate !== 'string' || !Array.isArray(r.tasks)) return null;
  const tasks: Task[] = [];
  for (const item of r.tasks) {
    if (typeof item !== 'object' || item === null) continue;
    const t = item as Record<string, unknown>;
    if (typeof t.id !== 'string' || typeof t.title !== 'string') continue;
    const category: CategoryKey =
      typeof t.category === 'string' && t.category in CATEGORIES ? (t.category as CategoryKey) : 'plan';
    const payments: Payment[] = [];
    if (Array.isArray(t.payments)) {
      for (const pi of t.payments) {
        if (typeof pi !== 'object' || pi === null) continue;
        const p = pi as Record<string, unknown>;
        if (typeof p.id !== 'string') continue;
        const repeat = Math.max(1, Math.floor(num(p.repeat, 1)));
        payments.push({
          id: p.id,
          label: typeof p.label === 'string' ? p.label : '',
          monthsBefore: Math.floor(num(p.monthsBefore, 0)),
          amount: Math.max(0, num(p.amount, 0)),
          repeat,
          kind: p.kind === 'in' ? 'in' : 'out',
          paidCount: clamp(Math.floor(num(p.paidCount, 0)), 0, repeat),
        });
      }
    }
    tasks.push({
      id: t.id,
      title: t.title,
      category,
      startBefore: Math.floor(num(t.startBefore, 12)),
      endBefore: Math.floor(num(t.endBefore, 6)),
      progress: clamp(num(t.progress, 0), 0, 100),
      note: typeof t.note === 'string' ? t.note : '',
      payments,
    });
  }
  return { openDate: r.openDate, ownFunds: Math.max(0, num(r.ownFunds, 0)), tasks };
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
function StatusChip({ status }: { status: Status }) {
  const m = STATUS_META[status];
  return (
    <span className="chip-status" style={{ color: m.color, background: m.bg }}>
      {m.label}
    </span>
  );
}

function CategoryChip({ category }: { category: CategoryKey }) {
  const c = CATEGORIES[category];
  return (
    <span className="chip-cat" style={{ borderColor: c.color, color: c.color }}>
      {c.label}
    </span>
  );
}

function ProgressBar({ value, color, expected }: { value: number; color: string; expected?: number }) {
  return (
    <div className="pbar">
      <div className="pbar-fill" style={{ width: `${clamp(value, 0, 100)}%`, background: color }} />
      {expected !== undefined && <div className="pbar-exp" style={{ left: `${clamp(expected, 0, 100)}%` }} title="計画上の進捗" />}
    </div>
  );
}

function TimingField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const dir = value < 0 ? 'after' : 'before';
  const n = Math.abs(value);
  return (
    <div className="timing">
      <span className="timing-pre">開業の</span>
      <input
        type="number"
        min={0}
        value={n}
        onChange={(e) => {
          const v = Math.max(0, Math.floor(Number(e.target.value)) || 0);
          onChange(dir === 'after' ? -v : v);
        }}
      />
      <span>ヶ月</span>
      <select
        value={dir}
        onChange={(e) => {
          if (e.target.value === 'after') onChange(-(n || 1));
          else onChange(n);
        }}
      >
        <option value="before">前</option>
        <option value="after">後</option>
      </select>
    </div>
  );
}

/* =========================================================
   タスク編集モーダル
   ========================================================= */
function TaskEditor(props: {
  task: Task;
  openIdx: number;
  onChange: (patch: Partial<Task>) => void;
  onPaymentChange: (payId: string, patch: Partial<Payment>) => void;
  onAddPayment: () => void;
  onDeletePayment: (payId: string) => void;
  onDeleteTask: () => void;
  onClose: () => void;
}) {
  const { task, openIdx, onChange, onPaymentChange, onAddPayment, onDeletePayment, onDeleteTask, onClose } = props;
  const sb = Math.max(task.startBefore, task.endBefore);
  const eb = Math.min(task.startBefore, task.endBefore);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>タスクの編集</h2>
          <button className="btn" onClick={onClose}>閉じる</button>
        </div>

        <div className="form-grid">
          <label className="field wide">
            <span>タスク名</span>
            <input type="text" value={task.title} onChange={(e) => onChange({ title: e.target.value })} />
          </label>

          <label className="field">
            <span>カテゴリ</span>
            <select value={task.category} onChange={(e) => onChange({ category: e.target.value as CategoryKey })}>
              {CATEGORY_KEYS.map((k) => (
                <option key={k} value={k}>
                  {CATEGORIES[k].label}
                </option>
              ))}
            </select>
          </label>

          <div className="field">
            <span>進捗 {task.progress}%</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={task.progress}
              onChange={(e) => onChange({ progress: Number(e.target.value) })}
            />
          </div>

          <div className="field">
            <span>開始時期</span>
            <TimingField value={task.startBefore} onChange={(v) => onChange({ startBefore: v })} />
          </div>
          <div className="field">
            <span>終了時期</span>
            <TimingField value={task.endBefore} onChange={(v) => onChange({ endBefore: v })} />
          </div>

          <div className="field wide hint">
            期間：{idxLabel(openIdx - sb)} 〜 {idxLabel(openIdx - eb)}（{sb - eb + 1}ヶ月間）
          </div>

          <label className="field wide">
            <span>メモ</span>
            <textarea rows={4} value={task.note} onChange={(e) => onChange({ note: e.target.value })} />
          </label>
        </div>

        <div className="pay-head">
          <h3>お金の出入り（支払い・入金）</h3>
          <button className="btn btn-primary" onClick={onAddPayment}>＋ 追加</button>
        </div>

        {task.payments.length === 0 && <p className="desc">このタスクに紐づく支払い・入金はありません。</p>}

        {task.payments.map((p) => {
          const rep = Math.max(1, p.repeat);
          const firstIdx = openIdx - p.monthsBefore;
          const lastIdx = firstIdx + rep - 1;
          return (
            <div className="pay-row" key={p.id}>
              <label className="field">
                <span>項目名</span>
                <input type="text" value={p.label} onChange={(e) => onPaymentChange(p.id, { label: e.target.value })} />
              </label>
              <label className="field">
                <span>区分</span>
                <select value={p.kind} onChange={(e) => onPaymentChange(p.id, { kind: e.target.value as PayKind })}>
                  <option value="out">支出</option>
                  <option value="in">入金（融資・売上など）</option>
                </select>
              </label>
              <label className="field">
                <span>1回の金額（円）</span>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={p.amount}
                  onChange={(e) => onPaymentChange(p.id, { amount: Math.max(0, Number(e.target.value) || 0) })}
                />
              </label>
              <div className="field">
                <span>最初の時期</span>
                <TimingField value={p.monthsBefore} onChange={(v) => onPaymentChange(p.id, { monthsBefore: v })} />
              </div>
              <label className="field">
                <span>毎月の回数</span>
                <input
                  type="number"
                  min={1}
                  value={p.repeat}
                  onChange={(e) => {
                    const v = Math.max(1, Math.floor(Number(e.target.value)) || 1);
                    onPaymentChange(p.id, { repeat: v, paidCount: Math.min(p.paidCount, v) });
                  }}
                />
              </label>
              <div className="field pay-sum">
                <span>合計・時期</span>
                <div>
                  <b>{yen(p.amount * rep)}</b>
                  <div className="hint">
                    {rep > 1 ? `${idxLabel(firstIdx)}〜${idxLabel(lastIdx)}` : idxLabel(firstIdx)}（{timingLabel(p.monthsBefore)}）
                  </div>
                </div>
              </div>
              <button className="btn btn-danger" onClick={() => onDeletePayment(p.id)}>削除</button>
            </div>
          );
        })}

        <div className="modal-foot">
          <button className="btn btn-danger" onClick={onDeleteTask}>このタスクを削除</button>
          <button className="btn btn-primary" onClick={onClose}>完了</button>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   ガントチャート
   ========================================================= */
function Gantt(props: {
  views: TaskView[];
  openIdx: number;
  openFrac: number;
  today: TodayInfo;
  onSelect: (id: string) => void;
}) {
  const { views, openIdx, openFrac, today, onSelect } = props;
  const CW = 26;
  const LW = 250;
  const RH = 38;
  const ref = useRef<HTMLDivElement>(null);

  const startIdx = Math.min(...views.map((v) => v.startIdx), openIdx);
  const endIdx = Math.max(...views.map((v) => v.endIdx), openIdx) + 2;
  const cols = endIdx - startIdx + 1;
  const trackW = cols * CW;

  const years: { year: number; count: number }[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const y = idxYear(i);
    const last = years[years.length - 1];
    if (last && last.year === y) last.count += 1;
    else years.push({ year: y, count: 1 });
  }

  const todayX = (today.idx - startIdx + today.frac) * CW;
  const openX = (openIdx - startIdx + openFrac) * CW;
  const showToday = todayX >= 0 && todayX <= trackW;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (todayX >= 0 && todayX <= trackW) el.scrollLeft = Math.max(0, todayX - 320);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="gantt-scroll" ref={ref}>
      <div className="gantt-inner" style={{ width: LW + trackW }}>
        <div className="g-head">
          <div className="g-corner" style={{ width: LW }}>タスク</div>
          <div style={{ width: trackW }}>
            <div className="g-years">
              {years.map((y) => (
                <div key={y.year} className="g-year" style={{ width: y.count * CW }}>
                  {y.year}年
                </div>
              ))}
            </div>
            <div className="g-months">
              {Array.from({ length: cols }).map((_, i) => {
                const idx = startIdx + i;
                const isOpen = idx === openIdx;
                const isToday = idx === today.idx;
                return (
                  <div
                    key={idx}
                    className="g-month"
                    style={{
                      width: CW,
                      fontWeight: isOpen || isToday ? 800 : 400,
                      color: isOpen ? '#b91c1c' : isToday ? '#1d4ed8' : '#6b7280',
                    }}
                  >
                    {idxMonth(idx)}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {views.map((v) => {
          const cat = CATEGORIES[v.category];
          const barW = v.duration * CW - 4;
          return (
            <div key={v.id} className="g-row" style={{ height: RH }}>
              <button className="g-label" style={{ width: LW }} onClick={() => onSelect(v.id)} title={v.title}>
                <span className="dot" style={{ background: STATUS_META[v.status].color }} />
                <span className="g-title">{v.title}</span>
              </button>
              <div className="g-track" style={{ width: trackW, backgroundSize: `${CW}px 100%` }}>
                <div
                  className="g-bar"
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect(v.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSelect(v.id);
                  }}
                  style={{
                    left: (v.startIdx - startIdx) * CW + 2,
                    width: barW,
                    background: `${cat.color}33`,
                    border: `1px solid ${cat.color}`,
                  }}
                  title={`${v.title}（${idxLabel(v.startIdx)}〜${idxLabel(v.endIdx)}・進捗${v.progress}%）`}
                >
                  <div className="g-fill" style={{ width: `${v.progress}%`, background: cat.color }} />
                  {barW >= 46 && <span className="g-pct">{v.progress}%</span>}
                </div>
                {v.payments.flatMap((p) => {
                  const rep = Math.max(1, p.repeat);
                  return Array.from({ length: rep }).map((_, r) => {
                    const idx = openIdx - (p.monthsBefore - r);
                    return (
                      <span
                        key={`${p.id}-${r}`}
                        className="g-pay"
                        style={{
                          left: (idx - startIdx) * CW + CW / 2 - 4,
                          background: p.kind === 'out' ? '#ef4444' : '#10b981',
                        }}
                        title={`${p.label}：${p.kind === 'out' ? '支出' : '入金'} ${yen(p.amount)}（${idxLabel(idx)}）`}
                      />
                    );
                  });
                })}
              </div>
            </div>
          );
        })}

        <div className="g-lines" style={{ left: LW, width: trackW }}>
          {showToday && (
            <div className="g-line g-today" style={{ left: todayX }}>
              <span>今日</span>
            </div>
          )}
          <div className="g-line g-open" style={{ left: openX }}>
            <span>開業日</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   グラフ：月次の支出・入金
   ========================================================= */
function FlowChart({ months, openIdx, todayIdx }: { months: CashMonth[]; openIdx: number; todayIdx: number }) {
  const W = 960;
  const H = 260;
  const ml = 64;
  const mr = 16;
  const mt = 16;
  const mb = 34;
  const n = months.length;
  if (n === 0) return null;

  const maxV = Math.max(1, ...months.map((m) => Math.max(m.out, m.inn)));
  const ticks = niceTicks(0, maxV * 1.05, 4);
  const yMax = ticks[ticks.length - 1] || 1;
  const slot = (W - ml - mr) / n;
  const bw = Math.max(2, slot * 0.38);
  const xc = (i: number) => ml + slot * (i + 0.5);
  const ys = (v: number) => H - mb - (v / yMax) * (H - mt - mb);
  const step = n > 48 ? 6 : n > 24 ? 3 : 1;
  const first = months[0].idx;
  const openI = openIdx - first;
  const todayI = todayIdx - first;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="月ごとの支出と入金">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={ml} x2={W - mr} y1={ys(t)} y2={ys(t)} stroke="#e5e7eb" />
          <text x={ml - 8} y={ys(t) + 4} textAnchor="end" fontSize="11" fill="#6b7280">
            {nf(t / 10000)}万
          </text>
        </g>
      ))}
      {months.map((m, i) => (
        <g key={m.idx}>
          {m.out > 0 && <rect x={xc(i) - bw} y={ys(m.out)} width={bw} height={H - mb - ys(m.out)} fill="#ef4444" />}
          {m.inn > 0 && <rect x={xc(i)} y={ys(m.inn)} width={bw} height={H - mb - ys(m.inn)} fill="#10b981" />}
          {i % step === 0 && (
            <text x={xc(i)} y={H - mb + 16} textAnchor="middle" fontSize="10" fill="#6b7280">
              {idxShort(m.idx)}
            </text>
          )}
        </g>
      ))}
      {openI >= 0 && openI < n && (
        <g>
          <line x1={xc(openI)} x2={xc(openI)} y1={mt} y2={H - mb} stroke="#b91c1c" strokeDasharray="4 4" />
          <text x={xc(openI) + 4} y={mt + 10} fontSize="11" fontWeight="700" fill="#b91c1c">開業</text>
        </g>
      )}
      {todayI >= 0 && todayI < n && (
        <g>
          <line x1={xc(todayI)} x2={xc(todayI)} y1={mt} y2={H - mb} stroke="#2563eb" strokeDasharray="4 4" />
          <text x={xc(todayI) + 4} y={mt + 22} fontSize="11" fontWeight="700" fill="#1d4ed8">今月</text>
        </g>
      )}
      <g transform={`translate(${ml + 8}, ${mt})`}>
        <rect width="150" height="22" rx="5" fill="#fff" stroke="#e5e7eb" />
        <rect x="8" y="7" width="10" height="8" fill="#ef4444" />
        <text x="22" y="15" fontSize="11" fill="#374151">支出</text>
        <rect x="64" y="7" width="10" height="8" fill="#10b981" />
        <text x="78" y="15" fontSize="11" fill="#374151">入金（融資・売上）</text>
      </g>
    </svg>
  );
}

/* =========================================================
   グラフ：資金残高の推移
   ========================================================= */
function BalanceChart({ months, openIdx, todayIdx }: { months: CashMonth[]; openIdx: number; todayIdx: number }) {
  const W = 960;
  const H = 260;
  const ml = 64;
  const mr = 16;
  const mt = 16;
  const mb = 34;
  const n = months.length;
  if (n === 0) return null;

  const vals = months.map((m) => m.balance);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const ticks = niceTicks(lo, hi * 1.05 || 1, 5);
  const yLo = ticks[0];
  const yHi = ticks[ticks.length - 1] || 1;
  const slot = (W - ml - mr) / n;
  const xc = (i: number) => ml + slot * (i + 0.5);
  const ys = (v: number) => H - mb - ((v - yLo) / (yHi - yLo || 1)) * (H - mt - mb);
  const step = n > 48 ? 6 : n > 24 ? 3 : 1;
  const first = months[0].idx;
  const openI = openIdx - first;
  const todayI = todayIdx - first;

  const line = months.map((m, i) => `${i === 0 ? 'M' : 'L'} ${xc(i)} ${ys(m.balance)}`).join(' ');
  const area = `${line} L ${xc(n - 1)} ${ys(0)} L ${xc(0)} ${ys(0)} Z`;
  const minM = months.reduce((a, b) => (b.balance < a.balance ? b : a), months[0]);
  const minI = months.indexOf(minM);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="資金残高の推移">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={ml} x2={W - mr} y1={ys(t)} y2={ys(t)} stroke={t === 0 ? '#6b7280' : '#e5e7eb'} strokeWidth={t === 0 ? 1.5 : 1} />
          <text x={ml - 8} y={ys(t) + 4} textAnchor="end" fontSize="11" fill="#6b7280">
            {nf(t / 10000)}万
          </text>
        </g>
      ))}
      <path d={area} fill="rgba(37,99,235,0.12)" />
      <path d={line} fill="none" stroke="#2563eb" strokeWidth="2.5" />
      {months.map((m, i) => (
        <g key={m.idx}>
          {m.balance < 0 && <circle cx={xc(i)} cy={ys(m.balance)} r="3.5" fill="#ef4444" />}
          {i % step === 0 && (
            <text x={xc(i)} y={H - mb + 16} textAnchor="middle" fontSize="10" fill="#6b7280">
              {idxShort(m.idx)}
            </text>
          )}
        </g>
      ))}
      {openI >= 0 && openI < n && (
        <g>
          <line x1={xc(openI)} x2={xc(openI)} y1={mt} y2={H - mb} stroke="#b91c1c" strokeDasharray="4 4" />
          <text x={xc(openI) + 4} y={mt + 10} fontSize="11" fontWeight="700" fill="#b91c1c">開業</text>
        </g>
      )}
      {todayI >= 0 && todayI < n && (
        <g>
          <line x1={xc(todayI)} x2={xc(todayI)} y1={mt} y2={H - mb} stroke="#2563eb" strokeDasharray="4 4" />
          <text x={xc(todayI) + 4} y={mt + 22} fontSize="11" fontWeight="700" fill="#1d4ed8">今月</text>
        </g>
      )}
      <g>
        <circle cx={xc(minI)} cy={ys(minM.balance)} r="6" fill={minM.balance < 0 ? '#ef4444' : '#f59e0b'} stroke="#fff" strokeWidth="2" />
        <text
          x={xc(minI) + (minI > n * 0.7 ? -10 : 10)}
          y={ys(minM.balance) + (minM.balance < 0 ? -10 : 18)}
          textAnchor={minI > n * 0.7 ? 'end' : 'start'}
          fontSize="11"
          fontWeight="700"
          fill={minM.balance < 0 ? '#b91c1c' : '#b45309'}
        >
          最低残高 {man(minM.balance)}（{idxLabel(minM.idx)}）
        </text>
      </g>
    </svg>
  );
}

/* =========================================================
   メインページ
   ========================================================= */
export default function RoadmapPage() {
  const [state, setState] = useState<AppState>(() => buildTemplate());
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [catFilter, setCatFilter] = useState<CategoryKey | 'all'>('all');
  const [onlyUnpaid, setOnlyUnpaid] = useState(false);

  // 保存データの読み込み
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = sanitize(JSON.parse(raw));
        if (s) setState(s);
      }
    } catch {
      // 読み込みに失敗した場合は初期テンプレートのまま
    }
    setNow(new Date());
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

  const openInfo = useMemo(() => parseYmd(state.openDate), [state.openDate]);
  const openIdx = monthIdx(openInfo.y, openInfo.m);
  const openFrac = (openInfo.d - 1) / daysIn(openInfo.y, openInfo.m);

  const today: TodayInfo = useMemo(() => {
    const d = now ?? new Date();
    return {
      idx: monthIdx(d.getFullYear(), d.getMonth() + 1),
      frac: (d.getDate() - 1) / daysIn(d.getFullYear(), d.getMonth() + 1),
      date: d,
    };
  }, [now]);

  const views: TaskView[] = useMemo(() => {
    return state.tasks
      .map((t) => {
        const sb = Math.max(t.startBefore, t.endBefore);
        const eb = Math.min(t.startBefore, t.endBefore);
        const startIdx = openIdx - sb;
        const endIdx = openIdx - eb;
        const duration = sb - eb + 1;
        const expected = expectedOf(startIdx, endIdx, today);
        const status = statusOf(t.progress, startIdx, endIdx, today, expected);
        const totalOut = t.payments.filter((p) => p.kind === 'out').reduce((s, p) => s + p.amount * Math.max(1, p.repeat), 0);
        const totalIn = t.payments.filter((p) => p.kind === 'in').reduce((s, p) => s + p.amount * Math.max(1, p.repeat), 0);
        return { ...t, sb, eb, startIdx, endIdx, duration, expected, status, totalOut, totalIn };
      })
      .sort((a, b) => b.sb - a.sb || b.eb - a.eb);
  }, [state.tasks, openIdx, today]);

  const insts = useMemo(() => buildInstallments(state.tasks, openIdx), [state.tasks, openIdx]);
  const cash = useMemo(() => buildCash(insts, state.ownFunds), [insts, state.ownFunds]);

  const filteredViews = useMemo(
    () => (catFilter === 'all' ? views : views.filter((v) => v.category === catFilter)),
    [views, catFilter]
  );

  /* ---- 更新系 ---- */
  const updateTask = (id: string, patch: Partial<Task>) =>
    setState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  const updatePayment = (taskId: string, payId: string, patch: Partial<Payment>) =>
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((t) =>
        t.id !== taskId ? t : { ...t, payments: t.payments.map((p) => (p.id === payId ? { ...p, ...patch } : p)) }
      ),
    }));

  const addPayment = (taskId: string) =>
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((t) =>
        t.id !== taskId
          ? t
          : {
              ...t,
              payments: [
                ...t.payments,
                {
                  id: `p${Date.now()}${Math.floor(Math.random() * 1000)}`,
                  label: '新しい支払い',
                  monthsBefore: Math.max(t.endBefore, 0),
                  amount: 0,
                  repeat: 1,
                  kind: 'out',
                  paidCount: 0,
                },
              ],
            }
      ),
    }));

  const deletePayment = (taskId: string, payId: string) =>
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((t) => (t.id !== taskId ? t : { ...t, payments: t.payments.filter((p) => p.id !== payId) })),
    }));

  const addTask = () => {
    const id = `t${Date.now()}`;
    const task: Task = { id, title: '新しいタスク', category: 'plan', startBefore: 12, endBefore: 6, progress: 0, note: '', payments: [] };
    setState((s) => ({ ...s, tasks: [...s.tasks, task] }));
    setEditingId(id);
  };

  const deleteTask = (id: string) => {
    if (!window.confirm('このタスクを削除します。よろしいですか？')) return;
    setState((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }));
    setEditingId(null);
  };

  const setInstPaid = (inst: Inst, checked: boolean) =>
    updatePayment(inst.taskId, inst.paymentId, { paidCount: checked ? inst.r + 1 : inst.r });

  const resetTemplate = () => {
    if (!window.confirm('すべてのタスクと入力内容を初期テンプレートに戻します。よろしいですか？')) return;
    setState(buildTemplate());
    setEditingId(null);
  };

  const exportJson = () => download('clinic-roadmap.json', JSON.stringify(state, null, 2), 'application/json');

  const onImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const s = sanitize(JSON.parse(String(reader.result)));
        if (s) setState(s);
        else window.alert('読み込めない形式のファイルです。');
      } catch {
        window.alert('ファイルの読み込みに失敗しました。');
      }
    };
    reader.readAsText(f);
    e.target.value = '';
  };

  const exportCsv = () => {
    const lines: string[] = [];
    lines.push('開業ロードマップ');
    lines.push(`開業日,${state.openDate}`);
    lines.push(`自己資金,${state.ownFunds}`);
    lines.push('');
    lines.push('【タスク一覧】');
    lines.push('タスク,カテゴリ,開始,終了,進捗(%),状態,支出合計,入金合計,メモ');
    views.forEach((v) => {
      lines.push(
        [
          v.title,
          CATEGORIES[v.category].label,
          idxLabel(v.startIdx),
          idxLabel(v.endIdx),
          v.progress,
          STATUS_META[v.status].label,
          v.totalOut,
          v.totalIn,
          v.note,
        ]
          .map(csvCell)
          .join(',')
      );
    });
    lines.push('');
    lines.push('【資金の出入り（月次）】');
    lines.push('月,タスク,項目,区分,金額,支払済み');
    insts.forEach((i) => {
      lines.push(
        [
          idxLabel(i.idx),
          i.taskTitle,
          i.rep > 1 ? `${i.label}（${i.r + 1}/${i.rep}回目）` : i.label,
          i.kind === 'out' ? '支出' : '入金',
          i.amount,
          i.paid ? '済' : '未',
        ]
          .map(csvCell)
          .join(',')
      );
    });
    lines.push('');
    lines.push('【資金残高の推移】');
    lines.push('月,支出,入金,収支,残高');
    cash.forEach((m) => lines.push([idxLabel(m.idx), m.out, m.inn, m.net, m.balance].join(',')));
    download('clinic-roadmap.csv', '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8;');
  };

  /* ---- 集計 ---- */
  const total = views.length;
  const avgProgress = total ? views.reduce((s, v) => s + v.progress, 0) / total : 0;
  const avgExpected = total ? views.reduce((s, v) => s + v.expected, 0) / total : 0;
  const doneCount = views.filter((v) => v.status === 'done').length;
  const overdue = views.filter((v) => v.status === 'overdue');
  const behind = views.filter((v) => v.status === 'behind');
  const active = views
    .filter((v) => v.status === 'ontrack' || v.status === 'behind')
    .sort((a, b) => b.expected - b.progress - (a.expected - a.progress));

  const totalOut = insts.filter((i) => i.kind === 'out').reduce((s, i) => s + i.amount, 0);
  const totalIn = insts.filter((i) => i.kind === 'in').reduce((s, i) => s + i.amount, 0);
  const paidOut = insts.filter((i) => i.kind === 'out' && i.paid).reduce((s, i) => s + i.amount, 0);
  const minMonth = cash.length ? cash.reduce((a, b) => (b.balance < a.balance ? b : a), cash[0]) : null;
  const shortMonths = cash.filter((m) => m.balance < 0);
  const upcomingPay = insts.filter((i) => !i.paid && i.idx >= today.idx && i.idx <= today.idx + 2);
  const latePay = insts.filter((i) => !i.paid && i.idx < today.idx);
  const out12 = insts
    .filter((i) => i.kind === 'out' && i.idx >= today.idx && i.idx < today.idx + 12)
    .reduce((s, i) => s + i.amount, 0);

  const cd = countdownText(openInfo, today.date);

  const catProgress = CATEGORY_KEYS.map((k) => {
    const list = views.filter((v) => v.category === k);
    if (!list.length) return null;
    return { key: k, avg: list.reduce((s, v) => s + v.progress, 0) / list.length, count: list.length };
  }).filter((x): x is { key: CategoryKey; avg: number; count: number } => x !== null);

  const alerts: { level: 'bad' | 'warn' | 'ok'; text: string }[] = [];
  if (overdue.length > 0) {
    alerts.push({
      level: 'bad',
      text: `期限を過ぎて未完了のタスクが${overdue.length}件あります（${overdue
        .slice(0, 3)
        .map((v) => v.title)
        .join('、')}${overdue.length > 3 ? ' ほか' : ''}）。`,
    });
  }
  if (behind.length > 0) {
    alerts.push({
      level: 'warn',
      text: `計画より進捗が遅れ気味のタスクが${behind.length}件あります（${behind
        .slice(0, 3)
        .map((v) => v.title)
        .join('、')}${behind.length > 3 ? ' ほか' : ''}）。`,
    });
  }
  if (shortMonths.length > 0 && minMonth) {
    alerts.push({
      level: 'bad',
      text: `${idxLabel(shortMonths[0].idx)}から資金残高がマイナスになります（最低 ${man(minMonth.balance)}・${idxLabel(
        minMonth.idx
      )}）。融資額・自己資金・支払時期を見直してください。`,
    });
  }
  if (latePay.length > 0) {
    alerts.push({
      level: 'warn',
      text: `支払い予定の月を過ぎているのにチェックがない項目が${latePay.length}件あります。支払い済みなら「資金計画」タブでチェックしてください。`,
    });
  }
  if (alerts.length === 0) {
    alerts.push({ level: 'ok', text: '今のところ、大きな遅れや資金ショートはありません。' });
  }

  const editing = state.tasks.find((t) => t.id === editingId) ?? null;

  if (!loaded) {
    return (
      <div className="rm-page">
        <style>{css}</style>
        <p style={{ padding: 24 }}>読み込み中…</p>
      </div>
    );
  }

  return (
    <div className="rm-page">
      <style>{css}</style>

      <header className="top">
        <div>
          <h1>開業5年ロードマップ＆逆算ガントチャート</h1>
          <p className="lead">
            開業日（Xデー）から逆算して、各マイルストーンの時期・進捗・お金の出入りを一覧で管理します。
          </p>
        </div>
        <div className="top-links">
          <Link href="/simulator" className="back">収支シミュレーター →</Link>
          <Link href="/" className="back">← ホームに戻る</Link>
        </div>
      </header>

      {/* ============ 基本設定 ============ */}
      <section className="panel settings">
        <label className="field">
          <span>開業日（Xデー）</span>
          <input
            type="date"
            value={state.openDate}
            onChange={(e) => {
              if (e.target.value) setState((s) => ({ ...s, openDate: e.target.value }));
            }}
          />
        </label>
        <label className="field">
          <span>自己資金（資金計画の起点残高・円）</span>
          <input
            type="number"
            min={0}
            step={500000}
            value={state.ownFunds}
            onChange={(e) => setState((s) => ({ ...s, ownFunds: Math.max(0, Number(e.target.value) || 0) }))}
          />
          <small>{man(state.ownFunds)}</small>
        </label>
        <div className="btn-row">
          <button className="btn" onClick={exportCsv}>CSV出力</button>
          <button className="btn" onClick={exportJson}>バックアップ保存</button>
          <label className="btn file-btn">
            バックアップ読込
            <input type="file" accept="application/json,.json" onChange={onImport} />
          </label>
          <button className="btn btn-danger" onClick={resetTemplate}>初期テンプレートに戻す</button>
        </div>
      </section>

      {/* ============ タブ ============ */}
      <nav className="tabs">
        {(
          [
            ['dashboard', 'ダッシュボード'],
            ['gantt', 'ガントチャート'],
            ['phases', '時期別ロードマップ'],
            ['cash', '資金計画（キャッシュアウト）'],
          ] as [TabKey, string][]
        ).map(([k, label]) => (
          <button key={k} className={`tab ${tab === k ? 'tab-on' : ''}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
        <button className="btn btn-primary tab-add" onClick={addTask}>＋ タスク追加</button>
      </nav>

      {/* ============ ダッシュボード ============ */}
      {tab === 'dashboard' && (
        <>
          <section className="hero">
            <div>
              <div className="hero-sub">開業日（Xデー）</div>
              <div className="hero-date">
                {openInfo.y}年{openInfo.m}月{openInfo.d}日
              </div>
            </div>
            <div className="hero-count">{cd.text}</div>
          </section>

          <section className="kpis">
            <div className="kpi">
              <div className="kpi-title">全体の進捗（タスク平均）</div>
              <div className="kpi-value">{nf(avgProgress)}%</div>
              <div className="kpi-sub">計画上の目安 {nf(avgExpected)}%</div>
              <ProgressBar value={avgProgress} color="#0d9488" expected={avgExpected} />
            </div>
            <div className="kpi">
              <div className="kpi-title">完了したタスク</div>
              <div className="kpi-value">
                {doneCount} / {total}
              </div>
              <div className="kpi-sub">期限超過 {overdue.length}件・遅れ気味 {behind.length}件</div>
            </div>
            <div className="kpi">
              <div className="kpi-title">総支出（開業後の運転費用を含む）</div>
              <div className="kpi-value">{man(totalOut)}</div>
              <div className="kpi-sub">支払済み {man(paidOut)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-title">入金（融資・売上）</div>
              <div className="kpi-value">{man(totalIn)}</div>
              <div className="kpi-sub">自己資金 {man(state.ownFunds)}</div>
            </div>
            <div className={`kpi ${minMonth && minMonth.balance < 0 ? 'kpi-bad' : ''}`}>
              <div className="kpi-title">資金残高が最も低い月</div>
              <div className="kpi-value">{minMonth ? man(minMonth.balance) : '—'}</div>
              <div className="kpi-sub">{minMonth ? idxLabel(minMonth.idx) : ''}</div>
            </div>
            <div className="kpi">
              <div className="kpi-title">今後12か月の支出</div>
              <div className="kpi-value">{man(out12)}</div>
              <div className="kpi-sub">今月から1年間</div>
            </div>
          </section>

          <section className="panel">
            <h2>注意が必要なこと</h2>
            {alerts.map((a, i) => (
              <div key={i} className={`alert alert-${a.level}`}>
                {a.text}
              </div>
            ))}
          </section>

          <div className="two-col">
            <section className="panel">
              <h2>いま進行中のタスク</h2>
              {active.length === 0 && <p className="desc">進行中のタスクはありません。</p>}
              {active.slice(0, 8).map((v) => (
                <div key={v.id} className="mini-task">
                  <div className="mini-head">
                    <button className="link-btn" onClick={() => setEditingId(v.id)}>{v.title}</button>
                    <StatusChip status={v.status} />
                  </div>
                  <ProgressBar value={v.progress} color={CATEGORIES[v.category].color} expected={v.expected} />
                  <div className="mini-sub">
                    {idxLabel(v.startIdx)}〜{idxLabel(v.endIdx)}・進捗 {v.progress}%（目安 {nf(v.expected)}%）
                  </div>
                </div>
              ))}
            </section>

            <section className="panel">
              <h2>直近3か月の支払い予定</h2>
              {upcomingPay.length === 0 && <p className="desc">この期間に未払いの項目はありません。</p>}
              {upcomingPay.map((i) => (
                <label key={i.key} className="pay-line">
                  <input type="checkbox" checked={i.paid} onChange={(e) => setInstPaid(i, e.target.checked)} />
                  <span className="pay-month">{idxLabel(i.idx)}</span>
                  <span className="pay-name">
                    {i.taskTitle}：{i.label}
                    {i.rep > 1 ? `（${i.r + 1}/${i.rep}回目）` : ''}
                  </span>
                  <b className={i.kind === 'out' ? 'neg' : 'pos'}>
                    {i.kind === 'out' ? '−' : '+'}
                    {man(i.amount)}
                  </b>
                </label>
              ))}
            </section>
          </div>

          <section className="panel">
            <h2>カテゴリ別の進捗</h2>
            {catProgress.map((c) => (
              <div key={c.key} className="cat-row">
                <div className="cat-name">
                  <span className="dot" style={{ background: CATEGORIES[c.key].color }} />
                  {CATEGORIES[c.key].label}（{c.count}）
                </div>
                <ProgressBar value={c.avg} color={CATEGORIES[c.key].color} />
                <div className="cat-val">{nf(c.avg)}%</div>
              </div>
            ))}
          </section>
        </>
      )}

      {/* ============ ガントチャート ============ */}
      {tab === 'gantt' && (
        <section className="panel">
          <h2>逆算ガントチャート</h2>
          <p className="desc">
            バーをクリックすると編集できます。濃い部分が進捗、赤い縦線が開業日、青い縦線が今日です。
            バーの下の赤い点は支出、緑の点は入金のタイミングです。
          </p>
          <div className="filter-row">
            <button className={`chip ${catFilter === 'all' ? 'chip-on' : ''}`} onClick={() => setCatFilter('all')}>
              すべて
            </button>
            {CATEGORY_KEYS.map((k) => (
              <button
                key={k}
                className={`chip ${catFilter === k ? 'chip-on' : ''}`}
                style={catFilter === k ? { background: CATEGORIES[k].color, borderColor: CATEGORIES[k].color, color: '#fff' } : { borderColor: CATEGORIES[k].color }}
                onClick={() => setCatFilter(k)}
              >
                {CATEGORIES[k].label}
              </button>
            ))}
          </div>
          <Gantt views={filteredViews} openIdx={openIdx} openFrac={openFrac} today={today} onSelect={setEditingId} />
          <div className="legend">
            {(Object.keys(STATUS_META) as Status[]).map((s) => (
              <span key={s} className="legend-item">
                <span className="dot" style={{ background: STATUS_META[s].color }} />
                {STATUS_META[s].label}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* ============ 時期別ロードマップ ============ */}
      {tab === 'phases' && (
        <>
          {BANDS.map((b) => {
            const list = views.filter((v) => {
              const band = [...BANDS].sort((x, y) => y.min - x.min).find((bb) => v.sb >= bb.min);
              return band?.key === b.key;
            });
            if (list.length === 0) return null;
            const avg = list.reduce((s, v) => s + v.progress, 0) / list.length;
            const bandOut = list.reduce((s, v) => s + v.totalOut, 0);
            const bandIn = list.reduce((s, v) => s + v.totalIn, 0);
            const from = openIdx - b.max;
            const to = openIdx - Math.max(b.min, -6);
            return (
              <section key={b.key} className="panel">
                <div className="band-head">
                  <div>
                    <h2>{b.label}</h2>
                    <div className="band-sub">
                      {b.sub}・{idxLabel(from)}〜{idxLabel(to)}
                    </div>
                  </div>
                  <div className="band-stat">
                    <div>進捗 {nf(avg)}%</div>
                    <div>
                      支出 {man(bandOut)}
                      {bandIn > 0 ? ` ／ 入金 ${man(bandIn)}` : ''}
                    </div>
                  </div>
                </div>
                <div className="cards">
                  {list.map((v) => (
                    <div key={v.id} className="task-card" style={{ borderLeftColor: CATEGORIES[v.category].color }}>
                      <div className="task-top">
                        <div className="task-title">{v.title}</div>
                        <StatusChip status={v.status} />
                      </div>
                      <div className="task-meta">
                        <CategoryChip category={v.category} />
                        <span>
                          {idxLabel(v.startIdx)}〜{idxLabel(v.endIdx)}（{timingLabel(v.sb)}〜{timingLabel(v.eb)}）
                        </span>
                      </div>
                      {v.note && <p className="task-note">{v.note}</p>}
                      <div className="task-progress">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={v.progress}
                          onChange={(e) => updateTask(v.id, { progress: Number(e.target.value) })}
                          aria-label={`${v.title}の進捗`}
                        />
                        <b>{v.progress}%</b>
                      </div>
                      <ProgressBar value={v.progress} color={CATEGORIES[v.category].color} expected={v.expected} />
                      {v.payments.length > 0 && (
                        <div className="task-pay">
                          {v.payments.map((p) => {
                            const rep = Math.max(1, p.repeat);
                            return (
                              <div key={p.id} className="task-pay-row">
                                <span>
                                  {timingLabel(p.monthsBefore)}：{p.label}
                                  {rep > 1 ? ` ×${rep}回` : ''}
                                </span>
                                <b className={p.kind === 'out' ? 'neg' : 'pos'}>
                                  {p.kind === 'out' ? '−' : '+'}
                                  {man(p.amount * rep)}
                                </b>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <button className="btn btn-small" onClick={() => setEditingId(v.id)}>編集</button>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}

      {/* ============ 資金計画 ============ */}
      {tab === 'cash' && (
        <>
          <section className="kpis">
            <div className="kpi">
              <div className="kpi-title">総支出</div>
              <div className="kpi-value">{man(totalOut)}</div>
              <div className="kpi-sub">支払済み {man(paidOut)} ／ 未払い {man(totalOut - paidOut)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-title">総入金（融資・売上）</div>
              <div className="kpi-value">{man(totalIn)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-title">自己資金</div>
              <div className="kpi-value">{man(state.ownFunds)}</div>
            </div>
            <div className={`kpi ${minMonth && minMonth.balance < 0 ? 'kpi-bad' : 'kpi-good'}`}>
              <div className="kpi-title">最低残高</div>
              <div className="kpi-value">{minMonth ? man(minMonth.balance) : '—'}</div>
              <div className="kpi-sub">{minMonth ? idxLabel(minMonth.idx) : ''}</div>
            </div>
            <div className={`kpi ${shortMonths.length > 0 ? 'kpi-bad' : 'kpi-good'}`}>
              <div className="kpi-title">資金ショートの月数</div>
              <div className="kpi-value">{shortMonths.length}ヶ月</div>
              <div className="kpi-sub">{shortMonths.length > 0 ? `${idxLabel(shortMonths[0].idx)}から` : '残高はマイナスになりません'}</div>
            </div>
          </section>

          <section className="panel">
            <h2>月ごとの支出と入金</h2>
            <FlowChart months={cash} openIdx={openIdx} todayIdx={today.idx} />
          </section>

          <section className="panel">
            <h2>資金残高の推移</h2>
            <p className="desc">自己資金を起点に、毎月の入金と支出を足し引きした残高です。赤い点はマイナスの月です。</p>
            <BalanceChart months={cash} openIdx={openIdx} todayIdx={today.idx} />
          </section>

          <section className="panel">
            <div className="band-head">
              <h2>月別の支払いスケジュール</h2>
              <label className="check-inline">
                <input type="checkbox" checked={onlyUnpaid} onChange={(e) => setOnlyUnpaid(e.target.checked)} />
                未払いだけ表示
              </label>
            </div>
            <p className="desc">支払い（入金）が済んだ項目にチェックを入れてください。繰り返しの項目は、前の月から順にチェックされます。</p>
            <div className="cm-table">
              {cash.map((m) => {
                const items = onlyUnpaid ? m.items.filter((i) => !i.paid) : m.items;
                if (items.length === 0) return null;
                const isOpen = m.idx === openIdx;
                const isNow = m.idx === today.idx;
                return (
                  <div key={m.idx} className={`cm-row ${isNow ? 'cm-now' : ''} ${isOpen ? 'cm-open' : ''}`}>
                    <div className="cm-month">
                      <b>{idxLabel(m.idx)}</b>
                      <div className="cm-tags">
                        {isNow && <span className="tag tag-now">今月</span>}
                        {isOpen && <span className="tag tag-open">開業月</span>}
                      </div>
                      <div className="cm-time">{timingLabel(openIdx - m.idx)}</div>
                    </div>
                    <div className="cm-items">
                      {items.map((i) => (
                        <label key={i.key} className="cm-item">
                          <input type="checkbox" checked={i.paid} onChange={(e) => setInstPaid(i, e.target.checked)} />
                          <span className="cm-name">
                            {i.taskTitle}：{i.label}
                            {i.rep > 1 ? `（${i.r + 1}/${i.rep}回目）` : ''}
                          </span>
                          <b className={i.kind === 'out' ? 'neg' : 'pos'}>
                            {i.kind === 'out' ? '−' : '+'}
                            {yen(i.amount)}
                          </b>
                        </label>
                      ))}
                    </div>
                    <div className="cm-sum">
                      <div>
                        支出 <b className="neg">{man(m.out)}</b>
                      </div>
                      <div>
                        入金 <b className="pos">{man(m.inn)}</b>
                      </div>
                      <div className={m.balance < 0 ? 'neg' : ''}>
                        残高 <b>{man(m.balance)}</b>
                      </div>
                    </div>
                  </div>
                );
              })}
              {cash.length === 0 && <p className="desc">支払い・入金が登録されていません。</p>}
            </div>
          </section>
        </>
      )}

      <p className="foot">
        ※ 金額・時期はすべて仮置きの例です。実際の見積りに合わせて編集してください。保健所・厚生局などの手続きの期限や必要書類は、地域や時期によって異なります。
        必ず管轄の窓口や専門家に確認してください。入力内容は、このブラウザの中にだけ自動保存されます（別の端末とは共有されません）。
      </p>

      {editing && (
        <TaskEditor
          task={editing}
          openIdx={openIdx}
          onChange={(patch) => updateTask(editing.id, patch)}
          onPaymentChange={(payId, patch) => updatePayment(editing.id, payId, patch)}
          onAddPayment={() => addPayment(editing.id)}
          onDeletePayment={(payId) => deletePayment(editing.id, payId)}
          onDeleteTask={() => deleteTask(editing.id)}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}

/* =========================================================
   スタイル
   ========================================================= */
const css = `
  .rm-page {
    min-height: 100vh;
    background: #f3f6f8;
    color: #1f2937;
    padding: 20px 16px 60px;
    font-family: -apple-system, BlinkMacSystemFont, "Hiragino Kaku Gothic ProN", "Hiragino Sans", Meiryo, "Segoe UI", sans-serif;
  }
  .rm-page > * { max-width: 1240px; margin-left: auto; margin-right: auto; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 14px; }
  .top h1 { font-size: 22px; margin: 0 0 6px; color: #0f766e; }
  .lead { margin: 0; font-size: 13px; color: #4b5563; line-height: 1.6; max-width: 720px; }
  .top-links { display: flex; gap: 8px; flex-wrap: wrap; }
  .back { font-size: 13px; color: #0f766e; text-decoration: none; border: 1px solid #99f6e4; padding: 6px 12px; border-radius: 999px; background: #fff; white-space: nowrap; }
  .back:hover { background: #f0fdfa; }

  .panel { background: #fff; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.07); margin-bottom: 16px; }
  .panel h2 { font-size: 16px; margin: 0 0 6px; color: #0f172a; }
  .desc { font-size: 12.5px; color: #6b7280; margin: 2px 0 10px; line-height: 1.6; }
  .hint { font-size: 12px; color: #6b7280; }

  .settings { display: grid; grid-template-columns: 220px 260px 1fr; gap: 14px; align-items: end; }
  @media (max-width: 900px) { .settings { grid-template-columns: 1fr; } }
  .field { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: #374151; }
  .field > span { font-weight: 600; }
  .field small { color: #0f766e; font-weight: 700; }
  .field input[type=text], .field input[type=number], .field input[type=date], .field select, .field textarea {
    border: 1px solid #d1d5db; border-radius: 8px; padding: 8px 10px; font-size: 14px; background: #fff; font-family: inherit; width: 100%; box-sizing: border-box;
  }
  .field input[type=range] { width: 100%; accent-color: #0d9488; }

  .btn-row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
  @media (max-width: 900px) { .btn-row { justify-content: flex-start; } }
  .btn { border: 1px solid #d1d5db; background: #fff; color: #374151; padding: 8px 14px; border-radius: 8px; font-size: 13px; cursor: pointer; font-family: inherit; }
  .btn:hover { background: #f9fafb; }
  .btn-primary { background: #0d9488; border-color: #0d9488; color: #fff; }
  .btn-primary:hover { background: #0f766e; }
  .btn-danger { color: #b91c1c; border-color: #fecaca; }
  .btn-danger:hover { background: #fef2f2; }
  .btn-small { padding: 5px 12px; font-size: 12px; margin-top: 10px; }
  .file-btn { position: relative; overflow: hidden; display: inline-block; }
  .file-btn input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }

  .tabs { display: flex; gap: 6px; margin-bottom: 14px; overflow-x: auto; align-items: center; padding-bottom: 2px; }
  .tab { border: 1px solid #d1d5db; background: #fff; border-radius: 999px; padding: 8px 16px; font-size: 13.5px; cursor: pointer; white-space: nowrap; font-family: inherit; color: #374151; }
  .tab-on { background: #0f766e; color: #fff; border-color: #0f766e; font-weight: 700; }
  .tab-add { margin-left: auto; white-space: nowrap; }

  .hero { background: linear-gradient(135deg, #0f766e, #0d9488); color: #fff; border-radius: 16px; padding: 20px 22px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .hero-sub { font-size: 12px; opacity: 0.85; }
  .hero-date { font-size: 28px; font-weight: 800; }
  .hero-count { font-size: 22px; font-weight: 800; background: rgba(255,255,255,0.18); padding: 8px 16px; border-radius: 12px; }

  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .kpi { background: #fff; border-radius: 12px; padding: 12px 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.07); border-left: 4px solid #cbd5e1; }
  .kpi-good { border-left-color: #10b981; }
  .kpi-bad { border-left-color: #ef4444; }
  .kpi-title { font-size: 11.5px; color: #6b7280; }
  .kpi-value { font-size: 21px; font-weight: 800; margin-top: 2px; color: #0f172a; }
  .kpi-sub { font-size: 11px; color: #9ca3af; margin: 2px 0 6px; }

  .pbar { position: relative; background: #e5e7eb; height: 10px; border-radius: 6px; overflow: visible; }
  .pbar-fill { height: 100%; border-radius: 6px; transition: width .2s; }
  .pbar-exp { position: absolute; top: -3px; width: 2px; height: 16px; background: #111827; opacity: 0.55; }

  .alert { padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-top: 8px; line-height: 1.6; }
  .alert-bad { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
  .alert-warn { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }
  .alert-ok { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }

  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 900px) { .two-col { grid-template-columns: 1fr; } }

  .mini-task { padding: 10px 0; border-bottom: 1px solid #f1f5f9; }
  .mini-head { display: flex; justify-content: space-between; gap: 8px; align-items: center; margin-bottom: 6px; }
  .mini-sub { font-size: 11.5px; color: #6b7280; margin-top: 4px; }
  .link-btn { background: none; border: none; padding: 0; color: #0f766e; font-size: 13.5px; font-weight: 700; cursor: pointer; text-align: left; font-family: inherit; }
  .link-btn:hover { text-decoration: underline; }

  .pay-line { display: grid; grid-template-columns: 20px 78px 1fr auto; gap: 8px; align-items: center; padding: 8px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; cursor: pointer; }
  .pay-month { color: #6b7280; font-size: 12px; }
  .pos { color: #059669; font-weight: 700; }
  .neg { color: #dc2626; font-weight: 700; }

  .cat-row { display: grid; grid-template-columns: 220px 1fr 50px; gap: 10px; align-items: center; padding: 6px 0; font-size: 13px; }
  @media (max-width: 600px) { .cat-row { grid-template-columns: 120px 1fr 44px; } }
  .cat-name { display: flex; align-items: center; gap: 6px; }
  .cat-val { text-align: right; font-weight: 700; }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }

  .chip-status { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
  .chip-cat { font-size: 11px; border: 1px solid; padding: 1px 8px; border-radius: 999px; white-space: nowrap; }

  .filter-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .chip { border: 1px solid #d1d5db; background: #fff; border-radius: 999px; padding: 4px 12px; font-size: 12px; cursor: pointer; font-family: inherit; color: #374151; }
  .chip-on { background: #0f766e; border-color: #0f766e; color: #fff; }

  .gantt-scroll { overflow: auto; max-height: 72vh; border: 1px solid #e5e7eb; border-radius: 10px; background: #fff; }
  .gantt-inner { position: relative; }
  .g-head { display: flex; position: sticky; top: 0; z-index: 6; background: #f8fafc; border-bottom: 1px solid #e5e7eb; }
  .g-corner { position: sticky; left: 0; z-index: 7; background: #f8fafc; padding: 10px 12px; font-size: 12px; font-weight: 700; color: #475569; box-sizing: border-box; border-right: 1px solid #e5e7eb; display: flex; align-items: flex-end; }
  .g-years { display: flex; }
  .g-year { box-sizing: border-box; border-left: 1px solid #cbd5e1; padding: 3px 6px; font-size: 12px; font-weight: 700; color: #334155; }
  .g-months { display: flex; }
  .g-month { box-sizing: border-box; text-align: center; font-size: 11px; padding: 3px 0; border-left: 1px solid #eef2f7; }
  .g-row { display: flex; border-bottom: 1px solid #f1f5f9; }
  .g-label { position: sticky; left: 0; z-index: 4; background: #fff; border: none; border-right: 1px solid #e5e7eb; display: flex; align-items: center; gap: 8px; padding: 0 12px; font-size: 12.5px; cursor: pointer; text-align: left; box-sizing: border-box; font-family: inherit; color: #1f2937; }
  .g-label:hover { background: #f0fdfa; }
  .g-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .g-track { position: relative; background-image: linear-gradient(to right, #eef2f7 1px, transparent 1px); }
  .g-bar { position: absolute; top: 7px; height: 20px; border-radius: 5px; overflow: hidden; cursor: pointer; box-sizing: border-box; }
  .g-fill { position: absolute; left: 0; top: 0; bottom: 0; opacity: 0.85; }
  .g-pct { position: relative; font-size: 10.5px; font-weight: 700; color: #111827; padding-left: 6px; line-height: 18px; mix-blend-mode: normal; }
  .g-pay { position: absolute; bottom: 2px; width: 8px; height: 8px; border-radius: 50%; border: 1px solid #fff; z-index: 2; }
  .g-lines { position: absolute; top: 0; bottom: 0; pointer-events: none; z-index: 5; }
  .g-line { position: absolute; top: 0; bottom: 0; width: 0; }
  .g-line span { position: absolute; top: 2px; left: 4px; font-size: 10.5px; font-weight: 800; background: #fff; padding: 0 4px; border-radius: 4px; white-space: nowrap; }
  .g-today { border-left: 2px solid #2563eb; }
  .g-today span { color: #1d4ed8; }
  .g-open { border-left: 2px dashed #dc2626; }
  .g-open span { color: #b91c1c; }
  .legend { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 10px; font-size: 12px; color: #4b5563; }
  .legend-item { display: inline-flex; align-items: center; gap: 5px; }

  .band-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 10px; }
  .band-sub { font-size: 12.5px; color: #6b7280; }
  .band-stat { text-align: right; font-size: 12.5px; color: #374151; font-weight: 700; line-height: 1.6; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
  .task-card { border: 1px solid #e5e7eb; border-left: 5px solid #6366f1; border-radius: 10px; padding: 12px; background: #fff; }
  .task-top { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
  .task-title { font-weight: 700; font-size: 14px; line-height: 1.5; }
  .task-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 6px 0; font-size: 12px; color: #6b7280; }
  .task-note { font-size: 12.5px; color: #4b5563; line-height: 1.6; margin: 6px 0; }
  .task-progress { display: grid; grid-template-columns: 1fr 44px; gap: 8px; align-items: center; margin: 6px 0 8px; }
  .task-progress input { width: 100%; accent-color: #0d9488; }
  .task-pay { margin-top: 10px; border-top: 1px dashed #e5e7eb; padding-top: 6px; }
  .task-pay-row { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 2px 0; color: #4b5563; }

  .chart { width: 100%; height: auto; display: block; }
  .check-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }

  .cm-table { display: flex; flex-direction: column; gap: 8px; }
  .cm-row { display: grid; grid-template-columns: 110px 1fr 150px; gap: 12px; border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px 12px; }
  @media (max-width: 800px) { .cm-row { grid-template-columns: 1fr; } }
  .cm-now { border-color: #2563eb; background: #eff6ff; }
  .cm-open { border-color: #dc2626; }
  .cm-month b { font-size: 14px; }
  .cm-time { font-size: 11.5px; color: #6b7280; margin-top: 2px; }
  .cm-tags { display: flex; gap: 4px; margin-top: 3px; }
  .tag { font-size: 10.5px; padding: 1px 6px; border-radius: 999px; font-weight: 700; }
  .tag-now { background: #dbeafe; color: #1d4ed8; }
  .tag-open { background: #fee2e2; color: #b91c1c; }
  .cm-item { display: grid; grid-template-columns: 20px 1fr auto; gap: 8px; align-items: center; padding: 4px 0; font-size: 13px; cursor: pointer; }
  .cm-sum { font-size: 12.5px; line-height: 1.8; text-align: right; }
  @media (max-width: 800px) { .cm-sum { text-align: left; display: flex; gap: 14px; flex-wrap: wrap; } }

  .modal-back { position: fixed; inset: 0; background: rgba(15,23,42,0.5); z-index: 50; display: flex; justify-content: center; align-items: flex-start; padding: 24px 12px; overflow-y: auto; max-width: none !important; }
  .modal { background: #fff; border-radius: 14px; width: 100%; max-width: 860px; padding: 18px; box-shadow: 0 10px 40px rgba(0,0,0,0.3); }
  .modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  .modal-head h2 { margin: 0; font-size: 18px; }
  .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  @media (max-width: 700px) { .form-grid { grid-template-columns: 1fr; } }
  .wide { grid-column: 1 / -1; }
  .timing { display: flex; align-items: center; gap: 6px; font-size: 13px; }
  .timing input { width: 70px !important; }
  .timing select { width: 70px !important; }
  .pay-head { display: flex; justify-content: space-between; align-items: center; margin: 18px 0 6px; }
  .pay-head h3 { margin: 0; font-size: 14px; color: #0f766e; }
  .pay-row { display: grid; grid-template-columns: 1.4fr 1fr 1fr 1.3fr 0.7fr 1.2fr auto; gap: 8px; align-items: end; padding: 10px; border: 1px solid #e5e7eb; border-radius: 10px; margin-bottom: 8px; background: #fafafa; }
  @media (max-width: 860px) { .pay-row { grid-template-columns: 1fr 1fr; } }
  .pay-sum div { font-size: 13px; }
  .modal-foot { display: flex; justify-content: space-between; margin-top: 16px; }

  .foot { font-size: 11.5px; color: #9ca3af; line-height: 1.7; padding: 0 4px; }
`;