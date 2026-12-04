"use client";

import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import Link from "next/link";

/* =========================================================
   型定義
========================================================= */

const CATEGORIES = ["内装", "医療機器", "IT/PC", "什器", "消耗品"] as const;
type Category = (typeof CATEGORIES)[number];

const STATUSES = ["未見積", "検討中", "発注済", "納品済"] as const;
type ItemStatus = (typeof STATUSES)[number];

type Item = {
  id: string;
  name: string;
  category: Category;
  vendor: string;
  estimate: number; // 見積額
  confirmed: number; // 確定額（0 = 未確定）
  dueDate: string; // 支払予定日 YYYY-MM-DD
  status: ItemStatus;
  paid: boolean;
  note: string;
};

type ItemInput = Omit<Item, "id">;

type BudgetData = {
  budgets: Record<Category, number>;
  items: Item[];
};

type SortKey = "due" | "amount" | "created";

/* =========================================================
   定数
========================================================= */

const STORAGE_KEY = "clinicBudgetTracker";

const DEFAULT_BUDGETS: Record<Category, number> = {
  内装: 15000000,
  医療機器: 10000000,
  "IT/PC": 3000000,
  什器: 2000000,
  消耗品: 1000000,
};

const INITIAL_DATA: BudgetData = {
  budgets: DEFAULT_BUDGETS,
  items: [],
};

const STATUS_BADGE: Record<ItemStatus, string> = {
  未見積: "bg-slate-100 text-slate-700",
  検討中: "bg-amber-100 text-amber-800",
  発注済: "bg-sky-100 text-sky-800",
  納品済: "bg-emerald-100 text-emerald-800",
};

const CATEGORY_BADGE: Record<Category, string> = {
  内装: "bg-orange-100 text-orange-800",
  医療機器: "bg-purple-100 text-purple-800",
  "IT/PC": "bg-sky-100 text-sky-800",
  什器: "bg-emerald-100 text-emerald-800",
  消耗品: "bg-slate-100 text-slate-700",
};

/* =========================================================
   共通関数
========================================================= */

function yen(value: number) {
  return `¥${value.toLocaleString("ja-JP")}`;
}

function toAmount(value: unknown) {
  return Math.max(0, Math.floor(Number(value) || 0));
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // http://192.168.x.x などでスマホ確認する場合の代替
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}

// 見込み額：確定額があれば確定額、なければ見積額
function forecastOf(item: Item) {
  return item.confirmed > 0 ? item.confirmed : item.estimate;
}

function isCommitted(item: Item) {
  return item.status === "発注済" || item.status === "納品済";
}

// 発注済み額：発注済・納品済のものだけ計上
function committedOf(item: Item) {
  return isCommitted(item) ? forecastOf(item) : 0;
}

// 支払いが必要なのに、まだ払っていないもの
function isUnpaid(item: Item) {
  return isCommitted(item) && !item.paid;
}

function percent(value: number, budget: number) {
  if (budget <= 0) return value > 0 ? 100 : 0;
  return (value / budget) * 100;
}

function rateText(value: number, budget: number) {
  if (budget <= 0) return "—";
  return `${Math.round((value / budget) * 100)}%`;
}

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

// 支払予定日までの日数（過ぎていればマイナス）
function daysUntil(dateText: string): number | null {
  if (!dateText) return null;
  const target = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  return Math.round((target.getTime() - startOfToday().getTime()) / 86400000);
}

function dueLabel(item: Item) {
  const days = daysUntil(item.dueDate);
  if (days === null) return "支払予定日 未設定";
  const date = item.dueDate.replace(/-/g, "/");
  if (!isUnpaid(item)) return `支払予定日：${date}`;
  if (days < 0) return `${date}（${Math.abs(days)}日超過）`;
  if (days === 0) return `${date}（今日）`;
  return `${date}（あと${days}日）`;
}

// 保存データを安全な形に整える
function normalizeItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Partial<Item>;
  const category: Category =
    m.category && (CATEGORIES as readonly string[]).includes(m.category) ? m.category : "消耗品";
  const status: ItemStatus =
    m.status && (STATUSES as readonly string[]).includes(m.status) ? m.status : "未見積";
  return {
    id: m.id ? String(m.id) : newId(),
    name: m.name ?? "無題の項目",
    category,
    vendor: m.vendor ?? "",
    estimate: toAmount(m.estimate),
    confirmed: toAmount(m.confirmed),
    dueDate: typeof m.dueDate === "string" ? m.dueDate : "",
    status,
    paid: Boolean(m.paid),
    note: m.note ?? "",
  };
}

function normalizeData(raw: unknown): BudgetData {
  if (!raw || typeof raw !== "object") throw new Error("データ形式が正しくありません");
  const data = raw as Partial<BudgetData>;
  if (!Array.isArray(data.items)) throw new Error("項目一覧がありません");

  const budgets = { ...DEFAULT_BUDGETS };
  if (data.budgets && typeof data.budgets === "object") {
    for (const category of CATEGORIES) {
      const value = (data.budgets as Partial<Record<Category, unknown>>)[category];
      if (value !== undefined) budgets[category] = toAmount(value);
    }
  }

  return {
    budgets,
    items: data.items.map(normalizeItem).filter((m): m is Item => m !== null),
  };
}

function csvCell(value: string | number | boolean) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/* =========================================================
   共通UI部品
========================================================= */

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 ${className}`}>
      {children}
    </section>
  );
}

function Badge({ children, className }: { children: ReactNode; className: string }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${className}`}>
      {children}
    </span>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
      {children}
    </p>
  );
}

// 薄い色＝見込み額、濃い色＝発注済み額
function BudgetBar({
  committed,
  forecast,
  budget,
  height = "h-3",
}: {
  committed: number;
  forecast: number;
  budget: number;
  height?: string;
}) {
  const over = forecast > budget;
  const forecastWidth = Math.min(100, percent(forecast, budget));
  const committedWidth = Math.min(100, percent(committed, budget));
  return (
    <div className={`relative ${height} overflow-hidden rounded-full bg-slate-200`}>
      <div
        className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${
          over ? "bg-red-300" : "bg-emerald-200"
        }`}
        style={{ width: `${forecastWidth}%` }}
      />
      <div
        className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${
          over ? "bg-red-500" : "bg-emerald-500"
        }`}
        style={{ width: `${committedWidth}%` }}
      />
    </div>
  );
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white text-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-lg font-black">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-full bg-slate-100 px-4 py-2 text-sm font-bold"
          >
            閉じる
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-8 pt-4">{children}</div>
      </div>
    </div>
  );
}

/* =========================================================
   項目の作成・編集フォーム
========================================================= */

function ItemForm({
  initial,
  defaultCategory,
  onSave,
  onDelete,
}: {
  initial?: Item;
  defaultCategory: Category;
  onSave: (input: ItemInput) => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [category, setCategory] = useState<Category>(initial?.category ?? defaultCategory);
  const [vendor, setVendor] = useState(initial?.vendor ?? "");
  const [status, setStatus] = useState<ItemStatus>(initial?.status ?? "未見積");
  const [estimate, setEstimate] = useState(initial ? String(initial.estimate) : "");
  const [confirmed, setConfirmed] = useState(initial && initial.confirmed > 0 ? String(initial.confirmed) : "");
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? "");
  const [paid, setPaid] = useState(initial?.paid ?? false);
  const [note, setNote] = useState(initial?.note ?? "");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      category,
      vendor: vendor.trim(),
      estimate: toAmount(estimate),
      confirmed: toAmount(confirmed),
      dueDate,
      status,
      paid: status === "発注済" || status === "納品済" ? paid : false,
      note: note.trim(),
    });
  };

  const field = "w-full rounded-xl bg-slate-100 p-3 text-base";
  const committed = status === "発注済" || status === "納品済";

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <label className="block text-sm font-bold">
        項目名
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="例：超音波診断装置、待合室の椅子"
          className={`mt-2 font-normal ${field}`}
        />
      </label>

      <div>
        <p className="mb-2 text-sm font-bold">カテゴリ</p>
        <div className="grid grid-cols-3 gap-2">
          {CATEGORIES.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={category === key}
              onClick={() => setCategory(key)}
              className={`rounded-xl p-3 text-sm font-bold ${
                category === key ? "bg-slate-900 text-white" : "bg-slate-100"
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-bold">ステータス</p>
        <div className="grid grid-cols-4 gap-2">
          {STATUSES.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={status === key}
              onClick={() => setStatus(key)}
              className={`rounded-xl p-3 text-xs font-bold ${
                status === key ? "bg-slate-900 text-white" : "bg-slate-100"
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <label className="block text-sm font-bold">
        業者・メーカー
        <input
          value={vendor}
          onChange={(e) => setVendor(e.target.value)}
          placeholder="例：○○メディカル"
          className={`mt-2 font-normal ${field}`}
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">
          見積額（円）
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={estimate}
            onChange={(e) => setEstimate(e.target.value)}
            placeholder="0"
            className={`mt-2 text-lg font-black ${field}`}
          />
        </label>
        <label className="block text-sm font-bold">
          確定額（円）
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={confirmed}
            onChange={(e) => setConfirmed(e.target.value)}
            placeholder="未確定は空欄"
            className={`mt-2 text-lg font-black ${field}`}
          />
        </label>
      </div>
      <p className="-mt-3 text-xs text-slate-500">
        確定額が空欄のときは、見積額で予算に計上します。
      </p>

      <label className="block text-sm font-bold">
        支払予定日
        <input
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          className={`mt-2 block font-normal ${field}`}
        />
      </label>

      {committed && (
        <label className="flex items-center gap-3 rounded-xl bg-slate-50 p-4 text-sm font-bold">
          <input
            type="checkbox"
            checked={paid}
            onChange={(e) => setPaid(e.target.checked)}
            className="h-5 w-5 accent-emerald-600"
          />
          支払い済み
        </label>
      )}

      <label className="block text-sm font-bold">
        メモ
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="例：納期は3月上旬。リース案もあり"
          className={`mt-2 font-normal ${field}`}
        />
      </label>

      <button type="submit" className="w-full rounded-full bg-emerald-600 p-4 font-black text-white">
        {initial ? "変更を保存する" : "項目を追加する"}
      </button>

      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="w-full rounded-full p-3 text-sm font-bold text-red-600 ring-1 ring-red-200"
        >
          この項目を削除
        </button>
      )}
    </form>
  );
}

/* =========================================================
   予算枠の設定フォーム
========================================================= */

function BudgetForm({
  budgets,
  onSave,
}: {
  budgets: Record<Category, number>;
  onSave: (next: Record<Category, number>) => void;
}) {
  const [values, setValues] = useState<Record<Category, string>>(() => {
    const initial = {} as Record<Category, string>;
    for (const category of CATEGORIES) initial[category] = String(budgets[category]);
    return initial;
  });

  const total = CATEGORIES.reduce((sum, c) => sum + toAmount(values[c]), 0);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next = {} as Record<Category, number>;
    for (const category of CATEGORIES) next[category] = toAmount(values[category]);
    onSave(next);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {CATEGORIES.map((category) => (
        <label key={category} className="block text-sm font-bold">
          {category}の予算枠（円）
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={values[category]}
            onChange={(e) => setValues((prev) => ({ ...prev, [category]: e.target.value }))}
            className="mt-2 w-full rounded-xl bg-slate-100 p-3 text-xl font-black"
          />
        </label>
      ))}
      <div className="rounded-xl bg-slate-50 p-4 text-center">
        <p className="text-xs font-bold text-slate-500">総予算</p>
        <p className="text-2xl font-black">{yen(total)}</p>
      </div>
      <button type="submit" className="w-full rounded-full bg-emerald-600 p-4 font-black text-white">
        予算枠を保存する
      </button>
    </form>
  );
}

/* =========================================================
   メイン画面
========================================================= */

export default function BudgetTrackerPage() {
  const [data, setData] = useState<BudgetData>(INITIAL_DATA);
  const [isLoaded, setIsLoaded] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<Category | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<ItemStatus | "ALL">("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("due");
  const [form, setForm] = useState<{ id: string | null } | null>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [toast, setToast] = useState("");

  /* ---------- 保存データの読み込み・保存 ---------- */
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setData(normalizeData(JSON.parse(saved)));
    } catch (error) {
      console.error("保存データの読み込みに失敗しました", error);
      // 上書きで消えないように元データを退避する
      if (saved) localStorage.setItem(`${STORAGE_KEY}_backup`, saved);
    }
    setIsLoaded(true);
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      console.error("データの保存に失敗しました", error);
    }
  }, [data, isLoaded]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const { budgets, items } = data;

  /* ---------- 集計 ---------- */
  const summary = useMemo(() => {
    const byCategory = CATEGORIES.map((category) => {
      const list = items.filter((i) => i.category === category);
      const budget = budgets[category];
      const forecast = list.reduce((sum, i) => sum + forecastOf(i), 0);
      const committed = list.reduce((sum, i) => sum + committedOf(i), 0);
      return {
        category,
        count: list.length,
        budget,
        forecast,
        committed,
        remaining: budget - forecast,
      };
    });

    const totalBudget = byCategory.reduce((sum, c) => sum + c.budget, 0);
    const totalForecast = byCategory.reduce((sum, c) => sum + c.forecast, 0);
    const totalCommitted = byCategory.reduce((sum, c) => sum + c.committed, 0);

    const unpaidItems = items
      .filter(isUnpaid)
      .sort((a, b) => (a.dueDate || "9999-99-99").localeCompare(b.dueDate || "9999-99-99"));
    const unpaidTotal = unpaidItems.reduce((sum, i) => sum + forecastOf(i), 0);
    const paidTotal = items
      .filter((i) => isCommitted(i) && i.paid)
      .reduce((sum, i) => sum + forecastOf(i), 0);
    const overdueItems = unpaidItems.filter((i) => {
      const days = daysUntil(i.dueDate);
      return days !== null && days < 0;
    });
    const soonItems = unpaidItems.filter((i) => {
      const days = daysUntil(i.dueDate);
      return days !== null && days >= 0 && days <= 30;
    });

    return {
      byCategory,
      totalBudget,
      totalForecast,
      totalCommitted,
      unpaidItems,
      unpaidTotal,
      paidTotal,
      overdueItems,
      soonItems,
    };
  }, [items, budgets]);

  const shownItems = useMemo(() => {
    const filtered = items.filter(
      (i) =>
        (categoryFilter === "ALL" || i.category === categoryFilter) &&
        (statusFilter === "ALL" || i.status === statusFilter)
    );
    if (sortKey === "amount") return [...filtered].sort((a, b) => forecastOf(b) - forecastOf(a));
    if (sortKey === "due") {
      return [...filtered].sort((a, b) =>
        (a.dueDate || "9999-99-99").localeCompare(b.dueDate || "9999-99-99")
      );
    }
    return filtered;
  }, [items, categoryFilter, statusFilter, sortKey]);

  /* ---------- 更新処理 ---------- */
  const updateItem = (id: string, patch: Partial<Item>) => {
    setData((prev) => ({
      ...prev,
      items: prev.items.map((i) => {
        if (i.id !== id) return i;
        const next = { ...i, ...patch };
        // 発注前に戻したら支払い済みも解除
        if (next.status !== "発注済" && next.status !== "納品済") next.paid = false;
        return next;
      }),
    }));
  };

  const saveItem = (input: ItemInput) => {
    const editingId = form?.id ?? null;
    if (editingId) {
      updateItem(editingId, input);
    } else {
      setData((prev) => ({ ...prev, items: [...prev.items, { id: newId(), ...input }] }));
    }
    setForm(null);
    setToast(editingId ? "変更を保存しました。" : "項目を追加しました。");
  };

  const deleteItem = (id: string) => {
    const target = items.find((i) => i.id === id);
    if (!target) return;
    if (!window.confirm(`「${target.name}」を削除しますか？\nこの操作は取り消せません。`)) return;
    setData((prev) => ({ ...prev, items: prev.items.filter((i) => i.id !== id) }));
    setForm(null);
    setToast("削除しました。");
  };

  const saveBudgets = (next: Record<Category, number>) => {
    setData((prev) => ({ ...prev, budgets: next }));
    setBudgetOpen(false);
    setToast("予算枠を保存しました。");
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "clinic-budget-backup.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportCsv = () => {
    const header = [
      "項目名",
      "カテゴリ",
      "業者",
      "ステータス",
      "見積額",
      "確定額",
      "計上額",
      "支払予定日",
      "支払済み",
      "メモ",
    ];
    const rows = items.map((i) => [
      i.name,
      i.category,
      i.vendor,
      i.status,
      i.estimate,
      i.confirmed,
      forecastOf(i),
      i.dueDate,
      i.paid ? "済" : "",
      i.note,
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "clinic-budget-items.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const next = normalizeData(JSON.parse(await file.text()));
      if (window.confirm("現在のデータをバックアップの内容で上書きしますか？")) {
        setData(next);
        setToast("データを復元しました。");
      }
    } catch {
      window.alert("バックアップファイルを読み込めませんでした。");
    }
    input.value = "";
  };

  /* ---------- 画面表示 ---------- */
  if (!isLoaded) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-950 font-black text-white">
        読み込み中...
      </main>
    );
  }

  const {
    byCategory,
    totalBudget,
    totalForecast,
    totalCommitted,
    unpaidItems,
    unpaidTotal,
    paidTotal,
    overdueItems,
    soonItems,
  } = summary;

  const totalRemaining = totalBudget - totalForecast;
  const overBudget = totalRemaining < 0;
  const editingItem = form?.id ? items.find((i) => i.id === form.id) : undefined;

  const chip = (active: boolean) =>
    `shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
      active ? "bg-slate-900 text-white" : "bg-white ring-1 ring-black/10"
    }`;

  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900">
      {/* ---------- ヘッダー ---------- */}
      <header className="sticky top-0 z-20 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-3">
          <div>
            <p className="text-[10px] font-bold tracking-widest text-slate-400">CLINIC OPENING PROJECT</p>
            <p className="text-sm font-black">発注＆予算消化トラッカー</p>
          </div>
          <Link
            href="/"
            className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-white active:bg-white/20"
          >
            ← ホーム
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-4 px-4 pb-32 pt-4">
        {/* ---------- 全体ダッシュボード ---------- */}
        <section className="rounded-3xl bg-slate-950 p-6 text-white">
          <p className="text-sm text-slate-400">総予算に対する消化状況</p>
          <p className="mt-1 text-5xl font-black">{rateText(totalCommitted, totalBudget)}</p>
          <p className="mt-1 text-xs text-slate-400">
            発注済み {yen(totalCommitted)} ／ 総予算 {yen(totalBudget)}
          </p>

          <div className="mt-4">
            <BudgetBar committed={totalCommitted} forecast={totalForecast} budget={totalBudget} height="h-4" />
            <div className="mt-2 flex items-center gap-4 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
                発注済み
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-200" />
                見込み（見積含む）
              </span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
            <div>
              <p className="text-xs text-slate-400">見込み額</p>
              <p className="text-xl font-black">{yen(totalForecast)}</p>
              <p className="text-xs text-slate-400">見込み率 {rateText(totalForecast, totalBudget)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">予算残高（見込みベース）</p>
              <p className={`text-xl font-black ${overBudget ? "text-red-400" : "text-emerald-400"}`}>
                {overBudget ? `-${yen(Math.abs(totalRemaining))}` : yen(totalRemaining)}
              </p>
              <p className="text-xs text-slate-400">
                発注残枠 {yen(Math.max(0, totalBudget - totalCommitted))}
              </p>
            </div>
          </div>

          {overBudget && (
            <p className="mt-4 rounded-xl bg-red-500/20 p-3 text-sm font-bold text-red-300">
              見込み額が総予算を {yen(Math.abs(totalRemaining))} 超えています。
            </p>
          )}
        </section>

        {/* ---------- 支払いサマリー ---------- */}
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-black">支払いの管理</h2>
            <span className="text-xs text-slate-500">支払済み {yen(paidTotal)}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-amber-50 p-4">
              <p className="text-xs font-bold text-amber-800">未払い合計（{unpaidItems.length}件）</p>
              <p className="mt-1 text-xl font-black text-amber-700">{yen(unpaidTotal)}</p>
            </div>
            <div className={`rounded-xl p-4 ${overdueItems.length > 0 ? "bg-red-50" : "bg-slate-50"}`}>
              <p
                className={`text-xs font-bold ${
                  overdueItems.length > 0 ? "text-red-700" : "text-slate-500"
                }`}
              >
                期限超過
              </p>
              <p
                className={`mt-1 text-xl font-black ${
                  overdueItems.length > 0 ? "text-red-600" : "text-slate-400"
                }`}
              >
                {overdueItems.length}件
              </p>
            </div>
          </div>

          <p className="mt-4 text-xs font-bold text-slate-500">
            支払期限が近い順（30日以内：{soonItems.length}件）
          </p>
          {unpaidItems.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">未払いの発注はありません。</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100">
              {unpaidItems.slice(0, 5).map((item) => {
                const days = daysUntil(item.dueDate);
                const late = days !== null && days < 0;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setForm({ id: item.id })}
                      className="flex w-full items-center justify-between gap-3 py-3 text-left"
                    >
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-bold">{item.name}</span>
                        <span className={`text-xs ${late ? "font-bold text-red-600" : "text-slate-500"}`}>
                          {dueLabel(item)}
                        </span>
                      </span>
                      <span className="shrink-0 font-black">{yen(forecastOf(item))}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {unpaidItems.length > 5 && (
            <p className="mt-1 text-xs text-slate-400">ほか {unpaidItems.length - 5} 件は下の一覧で確認できます。</p>
          )}
        </Card>

        {/* ---------- カテゴリ別予算 ---------- */}
        <div className="flex items-center justify-between pt-2">
          <h2 className="text-lg font-black">カテゴリ別の予算</h2>
          <button
            type="button"
            onClick={() => setBudgetOpen(true)}
            className="rounded-full bg-slate-900 px-4 py-2 text-xs font-bold text-white"
          >
            予算枠を設定
          </button>
        </div>

        <div className="space-y-3">
          {byCategory.map((c) => {
            const over = c.forecast > c.budget;
            const rate = percent(c.forecast, c.budget);
            const warn = !over && c.budget > 0 && rate >= 80;
            return (
              <button
                key={c.category}
                type="button"
                onClick={() => {
                  setCategoryFilter(c.category);
                  document.getElementById("item-list")?.scrollIntoView({ behavior: "smooth" });
                }}
                className="block w-full rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-black/5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Badge className={CATEGORY_BADGE[c.category]}>{c.category}</Badge>
                    <p className="mt-2 text-xs text-slate-500">予算枠 {yen(c.budget)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-black">{rateText(c.forecast, c.budget)}</p>
                    <p className="text-xs text-slate-500">見込み率（{c.count}件）</p>
                  </div>
                </div>
                <div className="mt-3">
                  <BudgetBar committed={c.committed} forecast={c.forecast} budget={c.budget} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="text-slate-500">発注済み</p>
                    <p className="font-black">{yen(c.committed)}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">見込み</p>
                    <p className="font-black">{yen(c.forecast)}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">残高</p>
                    <p className={`font-black ${over ? "text-red-600" : "text-emerald-600"}`}>
                      {over ? `-${yen(Math.abs(c.remaining))}` : yen(c.remaining)}
                    </p>
                  </div>
                </div>
                {over && <p className="mt-2 text-xs font-bold text-red-600">予算超過です。</p>}
                {warn && <p className="mt-2 text-xs font-bold text-amber-600">予算の8割を超えています。</p>}
              </button>
            );
          })}
        </div>

        {/* ---------- 項目一覧 ---------- */}
        <div id="item-list" className="flex items-center justify-between pt-4">
          <h2 className="text-lg font-black">発注項目（{shownItems.length}）</h2>
          <select
            aria-label="並び順"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="rounded-full bg-white px-4 py-2 text-xs font-bold ring-1 ring-black/10"
          >
            <option value="due">支払予定日順</option>
            <option value="amount">金額が大きい順</option>
            <option value="created">登録順</option>
          </select>
        </div>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <button type="button" onClick={() => setCategoryFilter("ALL")} className={chip(categoryFilter === "ALL")}>
            全カテゴリ
          </button>
          {CATEGORIES.map((c) => (
            <button key={c} type="button" onClick={() => setCategoryFilter(c)} className={chip(categoryFilter === c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <button type="button" onClick={() => setStatusFilter("ALL")} className={chip(statusFilter === "ALL")}>
            全ステータス
          </button>
          {STATUSES.map((s) => (
            <button key={s} type="button" onClick={() => setStatusFilter(s)} className={chip(statusFilter === s)}>
              {s}
            </button>
          ))}
        </div>

        {items.length === 0 ? (
          <Empty>
            まだ項目がありません。右下の「＋」から、見積中のものも含めて登録してみましょう。
          </Empty>
        ) : shownItems.length === 0 ? (
          <Empty>条件に合う項目がありません。絞り込みを変えてみてください。</Empty>
        ) : (
          <div className="space-y-3">
            {shownItems.map((item) => {
              const days = daysUntil(item.dueDate);
              const late = isUnpaid(item) && days !== null && days < 0;
              return (
                <article key={item.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
                  <button type="button" onClick={() => setForm({ id: item.id })} className="block w-full text-left">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-2xl font-black tracking-tight">{yen(forecastOf(item))}</p>
                      <Badge className={STATUS_BADGE[item.status]}>{item.status}</Badge>
                    </div>
                    <p className="mt-2 break-words font-bold">{item.name}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <Badge className={CATEGORY_BADGE[item.category]}>{item.category}</Badge>
                      {item.vendor && <span className="break-words">{item.vendor}</span>}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-500">
                      <p>
                        見積 <span className="font-bold text-slate-700">{yen(item.estimate)}</span>
                      </p>
                      <p>
                        確定{" "}
                        <span className="font-bold text-slate-700">
                          {item.confirmed > 0 ? yen(item.confirmed) : "未確定"}
                        </span>
                      </p>
                    </div>
                    <p className={`mt-2 text-xs ${late ? "font-bold text-red-600" : "text-slate-500"}`}>
                      {dueLabel(item)}
                    </p>
                    {item.note && (
                      <p className="mt-2 line-clamp-2 break-words text-xs text-slate-400">{item.note}</p>
                    )}
                  </button>

                  <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3">
                    <select
                      aria-label="ステータスを変更"
                      value={item.status}
                      onChange={(e) => updateItem(item.id, { status: e.target.value as ItemStatus })}
                      className="min-w-0 flex-1 rounded-full bg-slate-100 px-4 py-2 text-xs font-bold"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    {isCommitted(item) && (
                      <button
                        type="button"
                        aria-pressed={item.paid}
                        onClick={() => updateItem(item.id, { paid: !item.paid })}
                        className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
                          item.paid ? "bg-emerald-600 text-white" : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {item.paid ? "支払い済み" : "未払い"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* ---------- データ ---------- */}
        <Card className="mt-6 space-y-3">
          <h2 className="font-black">データの保存</h2>
          <p className="text-xs text-slate-500">
            データはこの端末のブラウザに保存されています。定期的にバックアップを保存してください。
          </p>
          <button
            type="button"
            onClick={exportCsv}
            className="w-full rounded-full bg-slate-100 p-3 text-sm font-bold"
          >
            項目一覧をCSVで保存（Excel用）
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="w-full rounded-full bg-slate-100 p-3 text-sm font-bold"
          >
            バックアップを保存する
          </button>
          <label className="block w-full cursor-pointer rounded-full bg-slate-100 p-3 text-center text-sm font-bold">
            バックアップから復元する
            <input type="file" accept=".json,application/json" onChange={importJson} className="sr-only" />
          </label>
        </Card>
      </main>

      {/* ---------- 追加ボタン ---------- */}
      <button
        type="button"
        aria-label="項目を追加"
        onClick={() => setForm({ id: null })}
        className="fixed bottom-6 right-6 z-30 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-600 text-4xl font-black leading-none text-white shadow-xl active:bg-emerald-700"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        +
      </button>

      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 bottom-28 z-50 mx-auto max-w-sm rounded-full bg-slate-900 px-5 py-3 text-center text-sm font-bold text-white shadow-xl"
        >
          {toast}
        </div>
      )}

      {form && (
        <Sheet title={form.id ? "項目を編集" : "新しい項目"} onClose={() => setForm(null)}>
          <ItemForm
            key={form.id ?? "new"}
            initial={editingItem}
            defaultCategory={categoryFilter === "ALL" ? "内装" : categoryFilter}
            onSave={saveItem}
            onDelete={form.id ? () => deleteItem(form.id as string) : undefined}
          />
        </Sheet>
      )}

      {budgetOpen && (
        <Sheet title="カテゴリ別の予算枠" onClose={() => setBudgetOpen(false)}>
          <BudgetForm budgets={budgets} onSave={saveBudgets} />
        </Sheet>
      )}
    </div>
  );
}