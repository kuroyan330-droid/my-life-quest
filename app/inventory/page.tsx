"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import Link from "next/link";

/* =========================================================
   型定義
========================================================= */

type Product = {
  id: string;
  name: string;
  category: string;
  cost: number; // 仕入値（税抜・1個あたり）
  price: number; // 販売価格（税込・1個あたり）
  taxRate: number; // 8 or 10
  reorderPoint: number; // 発注点（この数以下で警告・0で無効）
  createdAt: string;
};

type Lot = {
  id: string;
  productId: string;
  qty: number; // 入庫数
  remaining: number; // 残数
  expiry: string; // YYYY-MM-DD（空文字＝期限なし）
  unitCost: number; // このロットの仕入値（税抜）
  receivedAt: string; // YYYY-MM-DD
  note: string;
};

type MovementType = "入庫" | "販売" | "廃棄" | "棚卸調整";

type Movement = {
  id: string;
  at: string; // ISO
  type: MovementType;
  productId: string;
  productName: string;
  qty: number; // 棚卸調整のみ符号付き
  revenue: number; // 販売の税抜売上合計
  cost: number; // 入庫＝仕入額 / 販売＝売上原価 / 廃棄＝廃棄損 / 棚卸調整＝差分原価
  note: string;
};

type Settings = {
  warnDays: number; // 「注意」にする残日数
  dangerDays: number; // 「危険」にする残日数
};

type InventoryData = {
  products: Product[];
  lots: Lot[];
  movements: Movement[];
  settings: Settings;
};

type ProductInput = Omit<Product, "id" | "createdAt">;
type ReceiveInput = { productId: string; qty: number; expiry: string; unitCost: number; note: string };
type SellInput = { productId: string; qty: number; priceInclTax: number; note: string };

type Tab = "stock" | "alerts" | "history" | "settings";
type SortKey = "name" | "margin" | "profit" | "stock" | "expiry";
type ExpiryLevel = "expired" | "danger" | "warn" | "ok" | "none";

type SheetState =
  | { kind: "product"; id: string | null }
  | { kind: "receive"; productId: string }
  | { kind: "sell"; productId: string }
  | { kind: "adjust"; lotId: string }
  | null;

/* =========================================================
   定数
========================================================= */

const STORAGE_KEY = "myLifeQuest_inventory";
const BACKUP_KEY = "myLifeQuest_inventory_backup";

const CATEGORIES = [
  "サプリメント",
  "漢方関連",
  "セルフケア用品",
  "食品・飲料",
  "化粧品・スキンケア",
  "その他",
];

const DEFAULT_SETTINGS: Settings = { warnDays: 60, dangerDays: 30 };

const EMPTY_DATA: InventoryData = {
  products: [],
  lots: [],
  movements: [],
  settings: DEFAULT_SETTINGS,
};

const LEVEL_BADGE: Record<ExpiryLevel, string> = {
  expired: "bg-red-100 text-red-800",
  danger: "bg-orange-100 text-orange-800",
  warn: "bg-amber-100 text-amber-800",
  ok: "bg-emerald-100 text-emerald-800",
  none: "bg-slate-100 text-slate-600",
};

const MOVEMENT_BADGE: Record<MovementType, string> = {
  入庫: "bg-sky-100 text-sky-800",
  販売: "bg-emerald-100 text-emerald-800",
  廃棄: "bg-red-100 text-red-800",
  棚卸調整: "bg-slate-100 text-slate-700",
};

const FIELD = "w-full rounded-xl bg-slate-100 p-3 text-base";

/* =========================================================
   共通関数
========================================================= */

function yen(value: number) {
  const rounded = Math.round(value);
  return `${rounded < 0 ? "-" : ""}¥${Math.abs(rounded).toLocaleString("ja-JP")}`;
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function toDateStr(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function todayStr() {
  return toDateStr(new Date());
}

function addDaysStr(days: number) {
  const d = new Date();
  return toDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

// 期限までの日数（期限なしはnull・過ぎていればマイナス）
function daysUntil(expiry: string): number | null {
  if (!expiry) return null;
  const target = new Date(`${expiry}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function expiryLevel(days: number | null, settings: Settings): ExpiryLevel {
  if (days === null) return "none";
  if (days < 0) return "expired";
  if (days <= settings.dangerDays) return "danger";
  if (days <= settings.warnDays) return "warn";
  return "ok";
}

function expiryText(days: number | null) {
  if (days === null) return "期限なし";
  if (days < 0) return `期限切れ（${-days}日経過）`;
  if (days === 0) return "本日が期限";
  return `あと${days}日`;
}

function exTax(price: number, taxRate: number) {
  return price / (1 + taxRate / 100);
}

function profitOf(p: Product) {
  return exTax(p.price, p.taxRate) - p.cost;
}

function marginOf(p: Product) {
  const base = exTax(p.price, p.taxRate);
  return base > 0 ? (base - p.cost) / base : 0;
}

function pct(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function marginBadge(margin: number) {
  if (margin < 0) return "bg-red-100 text-red-800";
  if (margin < 0.3) return "bg-orange-100 text-orange-800";
  if (margin < 0.5) return "bg-sky-100 text-sky-800";
  return "bg-emerald-100 text-emerald-800";
}

// 期限の近い順（期限なしは最後）
function compareLots(a: Lot, b: Lot) {
  if (a.expiry === b.expiry) return a.receivedAt.localeCompare(b.receivedAt);
  if (!a.expiry) return 1;
  if (!b.expiry) return -1;
  return a.expiry.localeCompare(b.expiry);
}

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);

// 保存データ・バックアップを安全な形に整える
function normalizeData(raw: unknown): InventoryData {
  if (!raw || typeof raw !== "object") throw new Error("データ形式が正しくありません");
  const data = raw as Partial<Record<keyof InventoryData, unknown>>;
  if (!Array.isArray(data.products)) throw new Error("商品一覧がありません");

  const products: Product[] = data.products
    .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
    .map((p) => ({
      id: str(p.id) || newId(),
      name: str(p.name, "無題の商品"),
      category: str(p.category, "その他"),
      cost: Math.max(0, num(p.cost)),
      price: Math.max(0, num(p.price)),
      taxRate: p.taxRate === 8 ? 8 : 10,
      reorderPoint: Math.max(0, Math.floor(num(p.reorderPoint))),
      createdAt: str(p.createdAt, new Date().toISOString()),
    }));

  const lots: Lot[] = (Array.isArray(data.lots) ? data.lots : [])
    .filter((l): l is Record<string, unknown> => !!l && typeof l === "object")
    .map((l) => ({
      id: str(l.id) || newId(),
      productId: str(l.productId),
      qty: Math.max(0, Math.floor(num(l.qty))),
      remaining: Math.max(0, Math.floor(num(l.remaining))),
      expiry: str(l.expiry),
      unitCost: Math.max(0, num(l.unitCost)),
      receivedAt: str(l.receivedAt, todayStr()),
      note: str(l.note),
    }))
    .filter((l) => products.some((p) => p.id === l.productId));

  const types: MovementType[] = ["入庫", "販売", "廃棄", "棚卸調整"];
  const movements: Movement[] = (Array.isArray(data.movements) ? data.movements : [])
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
    .map((m) => ({
      id: str(m.id) || newId(),
      at: str(m.at, new Date().toISOString()),
      type: types.includes(m.type as MovementType) ? (m.type as MovementType) : "入庫",
      productId: str(m.productId),
      productName: str(m.productName, "不明な商品"),
      qty: num(m.qty),
      revenue: num(m.revenue),
      cost: num(m.cost),
      note: str(m.note),
    }));

  const s = (data.settings ?? {}) as Partial<Settings>;
  return {
    products,
    lots,
    movements,
    settings: {
      warnDays: num(s.warnDays, DEFAULT_SETTINGS.warnDays),
      dangerDays: num(s.dangerDays, DEFAULT_SETTINGS.dangerDays),
    },
  };
}

// サンプルデータ（期限は今日からの相対日数）
function makeSample(): InventoryData {
  const now = new Date().toISOString();
  const defs: { name: string; category: string; cost: number; price: number; taxRate: number; reorder: number; lots: [number, number | null][] }[] = [
    { name: "ビタミンD3 2000IU（60粒）", category: "サプリメント", cost: 1200, price: 2980, taxRate: 8, reorder: 5, lots: [[10, 120], [20, 400]] },
    { name: "乳酸菌サプリ（30包）", category: "サプリメント", cost: 1800, price: 4320, taxRate: 8, reorder: 5, lots: [[6, 25], [8, 200]] },
    { name: "葛根湯エキス茶（20包）", category: "漢方関連", cost: 600, price: 1480, taxRate: 8, reorder: 3, lots: [[4, -3]] },
    { name: "漢方入浴剤（5包）", category: "セルフケア用品", cost: 400, price: 1100, taxRate: 10, reorder: 5, lots: [[12, 45]] },
    { name: "温熱アイマスク", category: "セルフケア用品", cost: 300, price: 980, taxRate: 10, reorder: 5, lots: [[3, null]] },
  ];

  const products: Product[] = [];
  const lots: Lot[] = [];
  const movements: Movement[] = [];

  defs.forEach((d) => {
    const product: Product = {
      id: newId(),
      name: d.name,
      category: d.category,
      cost: d.cost,
      price: d.price,
      taxRate: d.taxRate,
      reorderPoint: d.reorder,
      createdAt: now,
    };
    products.push(product);
    d.lots.forEach(([qty, offset]) => {
      const lot: Lot = {
        id: newId(),
        productId: product.id,
        qty,
        remaining: qty,
        expiry: offset === null ? "" : addDaysStr(offset),
        unitCost: d.cost,
        receivedAt: todayStr(),
        note: "サンプル",
      };
      lots.push(lot);
      movements.push({
        id: newId(),
        at: now,
        type: "入庫",
        productId: product.id,
        productName: product.name,
        qty,
        revenue: 0,
        cost: qty * d.cost,
        note: "サンプル",
      });
    });
  });

  return { products, lots, movements, settings: DEFAULT_SETTINGS };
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

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
      {children}
    </div>
  );
}

function Badge({ children, className }: { children: ReactNode; className: string }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${className}`}>
      {children}
    </span>
  );
}

function Stat({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-black ${tone}`}>{value}</p>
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
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white text-slate-900 sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-lg font-black">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-bold"
          >
            ✕
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-8 pt-4">{children}</div>
      </div>
    </div>
  );
}

/* =========================================================
   フォーム
========================================================= */

function ProductForm({
  initial,
  onSave,
  onDelete,
}: {
  initial?: Product;
  onSave: (input: ProductInput) => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [category, setCategory] = useState(initial?.category ?? CATEGORIES[0]);
  const [cost, setCost] = useState(String(initial?.cost ?? ""));
  const [price, setPrice] = useState(String(initial?.price ?? ""));
  const [taxRate, setTaxRate] = useState(String(initial?.taxRate ?? 10));
  const [reorder, setReorder] = useState(String(initial?.reorderPoint ?? 3));

  const preview: Product = {
    id: "",
    name,
    category,
    cost: Math.max(0, Number(cost) || 0),
    price: Math.max(0, Number(price) || 0),
    taxRate: Number(taxRate) === 8 ? 8 : 10,
    reorderPoint: 0,
    createdAt: "",
  };
  const showPreview = preview.price > 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      category,
      cost: preview.cost,
      price: Math.floor(preview.price),
      taxRate: preview.taxRate,
      reorderPoint: Math.max(0, Math.floor(Number(reorder) || 0)),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <label className="block text-sm font-bold">
        商品名
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="例：ビタミンD3 2000IU（60粒）"
          className={`mt-2 font-normal ${FIELD}`}
        />
      </label>

      <label className="block text-sm font-bold">
        カテゴリ
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className={`mt-2 font-normal ${FIELD}`}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">
          仕入値（税抜・円）
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            required
            className={`mt-2 font-normal ${FIELD}`}
          />
        </label>
        <label className="block text-sm font-bold">
          販売価格（税込・円）
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            required
            className={`mt-2 font-normal ${FIELD}`}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">
          消費税率
          <select
            value={taxRate}
            onChange={(e) => setTaxRate(e.target.value)}
            className={`mt-2 font-normal ${FIELD}`}
          >
            <option value="10">10%（標準）</option>
            <option value="8">8%（軽減）</option>
          </select>
        </label>
        <label className="block text-sm font-bold">
          発注点（個）
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={reorder}
            onChange={(e) => setReorder(e.target.value)}
            className={`mt-2 font-normal ${FIELD}`}
          />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        税率は商品の区分に応じて設定してください。粗利は「販売価格÷(1+税率)」の税抜売上から仕入値を引いて計算します。
      </p>

      {showPreview && (
        <div className="rounded-xl bg-slate-50 p-4 text-sm">
          <p className="text-xs font-bold text-slate-500">粗利プレビュー</p>
          <p className="mt-1 font-black">
            1個あたり粗利 {yen(profitOf(preview))}　/　粗利率{" "}
            <span className={preview.cost > exTax(preview.price, preview.taxRate) ? "text-red-600" : "text-emerald-700"}>
              {pct(marginOf(preview))}
            </span>
          </p>
        </div>
      )}

      <button type="submit" className="w-full rounded-full bg-emerald-600 p-4 font-black text-white">
        {initial ? "変更を保存する" : "商品を追加する"}
      </button>

      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="w-full rounded-full p-3 text-sm font-bold text-red-600 ring-1 ring-red-200"
        >
          この商品を削除する
        </button>
      )}
    </form>
  );
}

function ReceiveForm({
  products,
  defaultProductId,
  onSave,
}: {
  products: Product[];
  defaultProductId: string;
  onSave: (input: ReceiveInput) => void;
}) {
  const first = products.find((p) => p.id === defaultProductId) ?? products[0];
  const [productId, setProductId] = useState(first?.id ?? "");
  const [qty, setQty] = useState("");
  const [expiry, setExpiry] = useState("");
  const [noExpiry, setNoExpiry] = useState(false);
  const [unitCost, setUnitCost] = useState(String(first?.cost ?? ""));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const changeProduct = (id: string) => {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p) setUnitCost(String(p.cost));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = Math.floor(Number(qty));
    if (!productId) return setError("商品を選んでください。");
    if (!(q >= 1)) return setError("入庫数は1以上の整数で入力してください。");
    if (!noExpiry && !expiry) return setError("賞味期限を入力するか「期限なし」にチェックしてください。");
    if (!noExpiry && expiry < todayStr()) return setError("すでに期限が切れている日付です。");
    const cost = Number(unitCost);
    if (!(cost >= 0)) return setError("仕入値を正しく入力してください。");
    onSave({ productId, qty: q, expiry: noExpiry ? "" : expiry, unitCost: cost, note: note.trim() });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <label className="block text-sm font-bold">
        商品
        <select
          value={productId}
          onChange={(e) => changeProduct(e.target.value)}
          className={`mt-2 font-normal ${FIELD}`}
        >
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">
          入庫数（個）
          <input
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className={`mt-2 text-2xl font-black ${FIELD}`}
          />
        </label>
        <label className="block text-sm font-bold">
          仕入値（税抜・円）
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            className={`mt-2 font-normal ${FIELD}`}
          />
        </label>
      </div>

      <label className="block text-sm font-bold">
        賞味・使用期限
        <input
          type="date"
          value={expiry}
          disabled={noExpiry}
          onChange={(e) => setExpiry(e.target.value)}
          className={`mt-2 block font-normal disabled:opacity-40 ${FIELD}`}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={noExpiry}
          onChange={(e) => setNoExpiry(e.target.checked)}
          className="h-5 w-5 accent-emerald-600"
        />
        期限なし（セルフケア用品など）
      </label>

      <label className="block text-sm font-bold">
        メモ（任意・ロット番号など）
        <input value={note} onChange={(e) => setNote(e.target.value)} className={`mt-2 font-normal ${FIELD}`} />
      </label>

      {error && <p className="text-sm font-bold text-red-600">{error}</p>}

      <button type="submit" className="w-full rounded-full bg-sky-600 p-4 font-black text-white">
        入庫する
      </button>
    </form>
  );
}

function SellForm({
  products,
  lots,
  defaultProductId,
  onSave,
}: {
  products: Product[];
  lots: Lot[];
  defaultProductId: string;
  onSave: (input: SellInput) => string | null;
}) {
  const first = products.find((p) => p.id === defaultProductId) ?? products[0];
  const [productId, setProductId] = useState(first?.id ?? "");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState(String(first?.price ?? ""));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const today = todayStr();
  const available = lots
    .filter((l) => l.productId === productId && l.remaining > 0 && (!l.expiry || l.expiry >= today))
    .reduce((total, l) => total + l.remaining, 0);

  const changeProduct = (id: string) => {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p) setPrice(String(p.price));
    setError("");
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = Math.floor(Number(qty));
    const priceInclTax = Number(price);
    if (!productId) return setError("商品を選んでください。");
    if (!(q >= 1)) return setError("販売数は1以上の整数で入力してください。");
    if (!(priceInclTax >= 0)) return setError("販売価格を正しく入力してください。");
    const result = onSave({ productId, qty: q, priceInclTax, note: note.trim() });
    if (result) setError(result);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <label className="block text-sm font-bold">
        商品
        <select
          value={productId}
          onChange={(e) => changeProduct(e.target.value)}
          className={`mt-2 font-normal ${FIELD}`}
        >
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-slate-600">
        販売できる在庫（期限内）：<span className="font-black">{available}</span> 個
        <span className="ml-1 text-xs text-slate-400">※期限の近いロットから自動で引き当てます</span>
      </p>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">
          販売数（個）
          <input
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className={`mt-2 text-2xl font-black ${FIELD}`}
          />
        </label>
        <label className="block text-sm font-bold">
          販売価格（税込・1個）
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className={`mt-2 font-normal ${FIELD}`}
          />
        </label>
      </div>

      <label className="block text-sm font-bold">
        メモ（任意）
        <input value={note} onChange={(e) => setNote(e.target.value)} className={`mt-2 font-normal ${FIELD}`} />
      </label>

      {error && <p className="text-sm font-bold text-red-600">{error}</p>}

      <button type="submit" className="w-full rounded-full bg-emerald-600 p-4 font-black text-white">
        販売を記録する
      </button>
    </form>
  );
}

function AdjustForm({
  lot,
  product,
  onSave,
}: {
  lot: Lot;
  product: Product | undefined;
  onSave: (counted: number) => void;
}) {
  const [counted, setCounted] = useState(String(lot.remaining));
  const [error, setError] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const value = Math.floor(Number(counted));
    if (!(value >= 0)) return setError("0以上の整数で入力してください。");
    onSave(value);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-xl bg-slate-50 p-4 text-sm">
        <p className="font-bold">{product?.name ?? "不明な商品"}</p>
        <p className="mt-1 text-slate-600">
          期限：{lot.expiry || "なし"}　/　帳簿上の残数：{lot.remaining} 個
        </p>
      </div>
      <label className="block text-sm font-bold">
        実際に数えた数（個）
        <input
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          value={counted}
          onChange={(e) => setCounted(e.target.value)}
          className={`mt-2 text-2xl font-black ${FIELD}`}
        />
      </label>
      {error && <p className="text-sm font-bold text-red-600">{error}</p>}
      <button type="submit" className="w-full rounded-full bg-slate-900 p-4 font-black text-white">
        棚卸の結果を反映する
      </button>
    </form>
  );
}

/* =========================================================
   メイン画面
========================================================= */

export default function InventoryPage() {
  const [data, setData] = useState<InventoryData>(EMPTY_DATA);
  const [isLoaded, setIsLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>("stock");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [monthOffset, setMonthOffset] = useState(0);
  const [typeFilter, setTypeFilter] = useState<"all" | MovementType>("all");
  const [toast, setToast] = useState("");

  /* ---------- 保存データの読み込み・保存 ---------- */
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setData(normalizeData(JSON.parse(saved)));
    } catch (error) {
      console.error("保存データの読み込みに失敗しました", error);
      if (saved) localStorage.setItem(BACKUP_KEY, saved);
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

  if (!isLoaded) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-950 font-black text-white">
        読み込み中...
      </main>
    );
  }

  const { products, lots, movements, settings } = data;
  const activeLots = lots.filter((l) => l.remaining > 0);
  const productById = (id: string) => products.find((p) => p.id === id);

  /* ---------- 操作 ---------- */
  const makeMovement = (
    product: Product,
    type: MovementType,
    values: Partial<Pick<Movement, "qty" | "revenue" | "cost" | "note">>
  ): Movement => ({
    id: newId(),
    at: new Date().toISOString(),
    type,
    productId: product.id,
    productName: product.name,
    qty: values.qty ?? 0,
    revenue: values.revenue ?? 0,
    cost: values.cost ?? 0,
    note: values.note ?? "",
  });

  const addMovement = (prev: InventoryData, movement: Movement) =>
    [movement, ...prev.movements].slice(0, 3000);

  const saveProduct = (input: ProductInput) => {
    const editingId = sheet?.kind === "product" ? sheet.id : null;
    if (editingId) {
      setData((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === editingId ? { ...p, ...input } : p)),
      }));
    } else {
      const product: Product = { id: newId(), ...input, createdAt: new Date().toISOString() };
      setData((prev) => ({ ...prev, products: [...prev.products, product] }));
    }
    setSheet(null);
    setToast(editingId ? "商品を更新しました。" : "商品を追加しました。");
  };

  const deleteProduct = (id: string) => {
    const product = productById(id);
    if (!product) return;
    const stock = lots.filter((l) => l.productId === id).reduce((t, l) => t + l.remaining, 0);
    const message =
      stock > 0
        ? `「${product.name}」には在庫が${stock}個あります。\n商品と在庫を削除しますか？（履歴は残ります）`
        : `「${product.name}」を削除しますか？（履歴は残ります）`;
    if (!window.confirm(message)) return;
    setData((prev) => ({
      ...prev,
      products: prev.products.filter((p) => p.id !== id),
      lots: prev.lots.filter((l) => l.productId !== id),
    }));
    setSheet(null);
    setToast("商品を削除しました。");
  };

  const receive = (input: ReceiveInput) => {
    const product = productById(input.productId);
    if (!product) return;
    const lot: Lot = {
      id: newId(),
      productId: product.id,
      qty: input.qty,
      remaining: input.qty,
      expiry: input.expiry,
      unitCost: input.unitCost,
      receivedAt: todayStr(),
      note: input.note,
    };
    setData((prev) => ({
      ...prev,
      lots: [...prev.lots, lot],
      movements: addMovement(
        prev,
        makeMovement(product, "入庫", {
          qty: input.qty,
          cost: input.qty * input.unitCost,
          note: input.note,
        })
      ),
    }));
    setSheet(null);
    setToast(`${product.name} を${input.qty}個入庫しました。`);
  };

  // 期限の近いロットから引き当てる（先に切れるものから売る）
  const sell = (input: SellInput): string | null => {
    const product = productById(input.productId);
    if (!product) return "商品が見つかりません。";
    const today = todayStr();
    const usable = lots
      .filter((l) => l.productId === product.id && l.remaining > 0 && (!l.expiry || l.expiry >= today))
      .sort(compareLots);
    const available = usable.reduce((t, l) => t + l.remaining, 0);
    if (input.qty > available) {
      return `販売できる在庫が足りません（期限内の在庫：${available}個）。`;
    }

    let rest = input.qty;
    let cost = 0;
    const remainingByLot: Record<string, number> = {};
    for (const lot of usable) {
      if (rest <= 0) break;
      const take = Math.min(lot.remaining, rest);
      remainingByLot[lot.id] = lot.remaining - take;
      cost += take * lot.unitCost;
      rest -= take;
    }
    const revenue = input.qty * exTax(input.priceInclTax, product.taxRate);

    setData((prev) => ({
      ...prev,
      lots: prev.lots.map((l) => (l.id in remainingByLot ? { ...l, remaining: remainingByLot[l.id] } : l)),
      movements: addMovement(
        prev,
        makeMovement(product, "販売", { qty: input.qty, revenue, cost, note: input.note })
      ),
    }));
    setSheet(null);
    setToast(`${product.name} を${input.qty}個販売しました。`);
    return null;
  };

  const disposeLot = (lot: Lot) => {
    const product = productById(lot.productId);
    if (!product) return;
    if (
      !window.confirm(
        `「${product.name}」（期限：${lot.expiry || "なし"}）の残り${lot.remaining}個を廃棄として記録しますか？\n廃棄損 ${yen(
          lot.remaining * lot.unitCost
        )} が計上されます。`
      )
    )
      return;
    setData((prev) => ({
      ...prev,
      lots: prev.lots.map((l) => (l.id === lot.id ? { ...l, remaining: 0 } : l)),
      movements: addMovement(
        prev,
        makeMovement(product, "廃棄", {
          qty: lot.remaining,
          cost: lot.remaining * lot.unitCost,
          note: lot.expiry ? `期限 ${lot.expiry}` : "",
        })
      ),
    }));
    setToast("廃棄を記録しました。");
  };

  const adjustLot = (lot: Lot, counted: number) => {
    const product = productById(lot.productId);
    if (!product) return;
    const diff = counted - lot.remaining;
    setData((prev) => ({
      ...prev,
      lots: prev.lots.map((l) => (l.id === lot.id ? { ...l, remaining: counted } : l)),
      movements:
        diff === 0
          ? prev.movements
          : addMovement(
              prev,
              makeMovement(product, "棚卸調整", {
                qty: diff,
                cost: diff * lot.unitCost,
                note: `帳簿${lot.remaining}個 → 実数${counted}個`,
              })
            ),
    }));
    setSheet(null);
    setToast("棚卸の結果を反映しました。");
  };

  const updateSettings = (patch: Partial<Settings>) => {
    setData((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  };

  const loadSample = () => {
    if (products.length > 0 && !window.confirm("現在のデータにサンプルを追加しますか？")) return;
    const sample = makeSample();
    setData((prev) => ({
      ...prev,
      products: [...prev.products, ...sample.products],
      lots: [...prev.lots, ...sample.lots],
      movements: [...sample.movements, ...prev.movements],
    }));
    setToast("サンプルデータを追加しました。");
  };

  const exportJson = () => {
    downloadFile("clinic-inventory-backup.json", JSON.stringify(data, null, 2), "application/json");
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

  /* ---------- 集計 ---------- */
  const stockOf = (productId: string) =>
    activeLots.filter((l) => l.productId === productId).reduce((t, l) => t + l.remaining, 0);

  const nearestExpiryOf = (productId: string) => {
    const withExpiry = activeLots.filter((l) => l.productId === productId && l.expiry).sort(compareLots);
    return withExpiry.length > 0 ? withExpiry[0].expiry : "";
  };

  const totalStockCost = activeLots.reduce((t, l) => t + l.remaining * l.unitCost, 0);
  const totalStockRevenue = activeLots.reduce((t, l) => {
    const p = productById(l.productId);
    return p ? t + l.remaining * exTax(p.price, p.taxRate) : t;
  }, 0);
  const stockMargin = totalStockRevenue > 0 ? (totalStockRevenue - totalStockCost) / totalStockRevenue : null;
  const avgMargin =
    products.length > 0 ? products.reduce((t, p) => t + marginOf(p), 0) / products.length : null;

  const alertLots = activeLots
    .map((lot) => ({ lot, days: daysUntil(lot.expiry) }))
    .filter((x): x is { lot: Lot; days: number } => x.days !== null && x.days <= settings.warnDays)
    .sort((a, b) => a.days - b.days);
  const expiredLots = alertLots.filter((x) => x.days < 0);
  const dangerLots = alertLots.filter((x) => x.days >= 0 && x.days <= settings.dangerDays);
  const atRiskCost = alertLots.reduce((t, x) => t + x.lot.remaining * x.lot.unitCost, 0);

  const lowStock = products.filter((p) => p.reorderPoint > 0 && stockOf(p.id) <= p.reorderPoint);
  const alertCount = alertLots.length + lowStock.length;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 1);
  const monthMovements = movements.filter((m) => {
    const t = new Date(m.at).getTime();
    return t >= monthStart.getTime() && t < monthEnd.getTime();
  });
  const monthSales = monthMovements.filter((m) => m.type === "販売");
  const monthRevenue = monthSales.reduce((t, m) => t + m.revenue, 0);
  const monthCogs = monthSales.reduce((t, m) => t + m.cost, 0);
  const monthGross = monthRevenue - monthCogs;
  const monthLoss = monthMovements.filter((m) => m.type === "廃棄").reduce((t, m) => t + m.cost, 0);
  const monthNet = monthGross - monthLoss;

  const ranking = Object.values(
    monthSales.reduce<Record<string, { name: string; qty: number; revenue: number; profit: number }>>((acc, m) => {
      const key = m.productId || m.productName;
      const row = acc[key] ?? { name: m.productName, qty: 0, revenue: 0, profit: 0 };
      row.qty += m.qty;
      row.revenue += m.revenue;
      row.profit += m.revenue - m.cost;
      acc[key] = row;
      return acc;
    }, {})
  ).sort((a, b) => b.profit - a.profit);

  const shownMovements = monthMovements.filter((m) => typeFilter === "all" || m.type === typeFilter).slice(0, 150);

  /* ---------- 商品一覧の絞り込み・並べ替え ---------- */
  const filtered = products
    .filter((p) => (categoryFilter === "all" ? true : p.category === categoryFilter))
    .filter((p) => (query.trim() ? p.name.toLowerCase().includes(query.trim().toLowerCase()) : true));

  const shownProducts = [...filtered].sort((a, b) => {
    switch (sortKey) {
      case "margin":
        return marginOf(b) - marginOf(a);
      case "profit":
        return profitOf(b) - profitOf(a);
      case "stock":
        return stockOf(a.id) - stockOf(b.id);
      case "expiry": {
        const ea = nearestExpiryOf(a.id);
        const eb = nearestExpiryOf(b.id);
        if (ea === eb) return 0;
        if (!ea) return 1;
        if (!eb) return -1;
        return ea.localeCompare(eb);
      }
      default:
        return a.name.localeCompare(b.name, "ja");
    }
  });

  const exportProductsCsv = () => {
    const header = [
      "商品名",
      "カテゴリ",
      "仕入値(税抜)",
      "販売価格(税込)",
      "税率",
      "粗利額(税抜)",
      "粗利率",
      "現在庫",
      "在庫原価",
      "直近の期限",
    ];
    const rows = products.map((p) => {
      const stock = stockOf(p.id);
      const stockCost = activeLots.filter((l) => l.productId === p.id).reduce((t, l) => t + l.remaining * l.unitCost, 0);
      return [
        p.name,
        p.category,
        p.cost,
        p.price,
        `${p.taxRate}%`,
        Math.round(profitOf(p)),
        pct(marginOf(p)),
        stock,
        Math.round(stockCost),
        nearestExpiryOf(p.id),
      ];
    });
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("clinic-products.csv", "\uFEFF" + csv, "text/csv");
  };

  const exportLotsCsv = () => {
    const header = ["商品名", "入庫日", "期限", "入庫数", "残数", "仕入値(税抜)", "メモ"];
    const rows = [...activeLots].sort(compareLots).map((l) => [
      productById(l.productId)?.name ?? "不明",
      l.receivedAt,
      l.expiry,
      l.qty,
      l.remaining,
      l.unitCost,
      l.note,
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadFile("clinic-lots.csv", "\uFEFF" + csv, "text/csv");
  };

  /* ---------- 画面部品 ---------- */
  const lotRow = (lot: Lot, days: number | null) => {
    const product = productById(lot.productId);
    const level = expiryLevel(days, settings);
    return (
      <div key={lot.id} className="rounded-xl bg-slate-50 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="break-words text-sm font-bold">{product?.name ?? "不明な商品"}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              期限 {lot.expiry || "なし"}　/　残り {lot.remaining} 個　/　原価 {yen(lot.remaining * lot.unitCost)}
            </p>
          </div>
          <Badge className={`shrink-0 ${LEVEL_BADGE[level]}`}>{expiryText(days)}</Badge>
        </div>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => setSheet({ kind: "adjust", lotId: lot.id })}
            className="rounded-full bg-white px-4 py-2 text-xs font-bold ring-1 ring-black/10"
          >
            棚卸
          </button>
          <button
            type="button"
            onClick={() => disposeLot(lot)}
            className="rounded-full px-4 py-2 text-xs font-bold text-red-600 ring-1 ring-red-200"
          >
            廃棄する
          </button>
        </div>
      </div>
    );
  };

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "stock", label: "在庫一覧", count: 0 },
    { key: "alerts", label: "アラート", count: alertCount },
    { key: "history", label: "売上・履歴", count: 0 },
    { key: "settings", label: "設定", count: 0 },
  ];

  const firstProductId = products[0]?.id ?? "";
  const editingProduct = sheet?.kind === "product" && sheet.id ? productById(sheet.id) : undefined;
  const adjustingLot = sheet?.kind === "adjust" ? lots.find((l) => l.id === sheet.lotId) : undefined;

  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900">
      {/* ---------- ヘッダー ---------- */}
      <header className="sticky top-0 z-20 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div>
            <p className="text-[10px] font-bold tracking-widest text-slate-400">CLINIC RETAIL</p>
            <h1 className="text-base font-black">物販 在庫・賞味期限・粗利管理</h1>
          </div>
          <Link href="/" className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-xs font-bold">
            ← ホーム
          </Link>
        </div>
        <div className="mx-auto grid max-w-3xl grid-cols-4 px-2">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-current={tab === item.key ? "page" : undefined}
              onClick={() => setTab(item.key)}
              className={`relative border-b-2 py-3 text-xs font-black ${
                tab === item.key ? "border-emerald-400 text-white" : "border-transparent text-slate-400"
              }`}
            >
              {item.label}
              {item.count > 0 && (
                <span className="ml-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] leading-none text-white">
                  {item.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-4">
        {/* ---------- 在庫一覧 ---------- */}
        {tab === "stock" && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="登録商品" value={`${products.length} 品目`} />
              <Stat label="在庫金額（原価）" value={yen(totalStockCost)} />
              <Stat
                label="在庫ベース粗利率"
                value={stockMargin === null ? (avgMargin === null ? "-" : pct(avgMargin)) : pct(stockMargin)}
                tone="text-emerald-700"
              />
              <Stat
                label="期限アラート"
                value={`${alertLots.length} ロット`}
                tone={alertLots.length > 0 ? "text-red-600" : ""}
              />
            </div>

            {(expiredLots.length > 0 || dangerLots.length > 0) && (
              <button
                type="button"
                onClick={() => setTab("alerts")}
                className="block w-full rounded-2xl bg-red-50 p-4 text-left ring-1 ring-red-200"
              >
                <p className="text-sm font-black text-red-800">
                  {expiredLots.length > 0 && `期限切れ ${expiredLots.length} ロット`}
                  {expiredLots.length > 0 && dangerLots.length > 0 && "／"}
                  {dangerLots.length > 0 && `期限${settings.dangerDays}日以内 ${dangerLots.length} ロット`}
                </p>
                <p className="mt-1 text-xs text-red-700">タップして詳細を確認（廃棄・値引き判断に）</p>
              </button>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSheet({ kind: "product", id: null })}
                className="flex-1 rounded-full bg-slate-900 p-3 text-sm font-black text-white"
              >
                ＋ 商品を登録
              </button>
              <button
                type="button"
                disabled={products.length === 0}
                onClick={() => setSheet({ kind: "receive", productId: firstProductId })}
                className="flex-1 rounded-full bg-sky-600 p-3 text-sm font-black text-white disabled:opacity-40"
              >
                入庫
              </button>
              <button
                type="button"
                disabled={products.length === 0}
                onClick={() => setSheet({ kind: "sell", productId: firstProductId })}
                className="flex-1 rounded-full bg-emerald-600 p-3 text-sm font-black text-white disabled:opacity-40"
              >
                販売
              </button>
            </div>

            {products.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="商品名で検索"
                  aria-label="商品名で検索"
                  className="col-span-3 rounded-xl bg-white p-3 text-base ring-1 ring-black/10 sm:col-span-1"
                />
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="カテゴリ"
                  className="col-span-1 rounded-xl bg-white p-3 text-sm ring-1 ring-black/10 sm:col-span-1"
                >
                  <option value="all">全カテゴリ</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                  aria-label="並べ替え"
                  className="col-span-2 rounded-xl bg-white p-3 text-sm ring-1 ring-black/10 sm:col-span-1"
                >
                  <option value="name">名前順</option>
                  <option value="margin">粗利率が高い順</option>
                  <option value="profit">粗利額が高い順</option>
                  <option value="stock">在庫が少ない順</option>
                  <option value="expiry">期限が近い順</option>
                </select>
              </div>
            )}

            {products.length === 0 ? (
              <Empty>
                <p>まだ商品が登録されていません。</p>
                <button
                  type="button"
                  onClick={loadSample}
                  className="mt-3 font-bold text-emerald-700 underline"
                >
                  サンプルデータで試してみる
                </button>
              </Empty>
            ) : shownProducts.length === 0 ? (
              <Empty>条件に合う商品がありません。</Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {shownProducts.map((p) => {
                  const stock = stockOf(p.id);
                  const nearest = nearestExpiryOf(p.id);
                  const days = daysUntil(nearest);
                  const level = expiryLevel(days, settings);
                  const margin = marginOf(p);
                  const low = p.reorderPoint > 0 && stock <= p.reorderPoint;
                  return (
                    <article key={p.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-words font-black">{p.name}</p>
                          <p className="mt-1 text-xs text-slate-500">
                            {p.category}　/　税率{p.taxRate}%
                          </p>
                        </div>
                        <Badge className={`shrink-0 ${marginBadge(margin)}`}>粗利率 {pct(margin)}</Badge>
                      </div>

                      <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
                        <div className="rounded-xl bg-slate-50 p-2">
                          <dt className="text-[10px] text-slate-500">仕入値</dt>
                          <dd className="text-sm font-black">{yen(p.cost)}</dd>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-2">
                          <dt className="text-[10px] text-slate-500">販売価格</dt>
                          <dd className="text-sm font-black">{yen(p.price)}</dd>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-2">
                          <dt className="text-[10px] text-slate-500">粗利額</dt>
                          <dd className={`text-sm font-black ${profitOf(p) < 0 ? "text-red-600" : ""}`}>
                            {yen(profitOf(p))}
                          </dd>
                        </div>
                        <div className={`rounded-xl p-2 ${low ? "bg-orange-50" : "bg-slate-50"}`}>
                          <dt className="text-[10px] text-slate-500">現在庫</dt>
                          <dd className={`text-sm font-black ${low ? "text-orange-700" : ""}`}>{stock}</dd>
                        </div>
                      </dl>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {nearest ? (
                          <Badge className={LEVEL_BADGE[level]}>
                            直近の期限 {nearest}（{expiryText(days)}）
                          </Badge>
                        ) : (
                          <Badge className={LEVEL_BADGE.none}>{stock > 0 ? "期限なしの在庫のみ" : "在庫なし"}</Badge>
                        )}
                        {low && <Badge className="bg-orange-100 text-orange-800">発注点以下</Badge>}
                      </div>

                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSheet({ kind: "receive", productId: p.id })}
                          className="flex-1 rounded-full bg-sky-50 p-2.5 text-xs font-black text-sky-800"
                        >
                          入庫
                        </button>
                        <button
                          type="button"
                          onClick={() => setSheet({ kind: "sell", productId: p.id })}
                          className="flex-1 rounded-full bg-emerald-50 p-2.5 text-xs font-black text-emerald-800"
                        >
                          販売
                        </button>
                        <button
                          type="button"
                          onClick={() => setSheet({ kind: "product", id: p.id })}
                          className="flex-1 rounded-full bg-slate-100 p-2.5 text-xs font-black"
                        >
                          編集
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ---------- アラート ---------- */}
        {tab === "alerts" && (
          <>
            <h2 className="text-2xl font-black">アラート</h2>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="期限切れ" value={`${expiredLots.length} ロット`} tone={expiredLots.length ? "text-red-600" : ""} />
              <Stat
                label={`${settings.dangerDays}日以内`}
                value={`${dangerLots.length} ロット`}
                tone={dangerLots.length ? "text-orange-600" : ""}
              />
              <Stat label="対象の原価" value={yen(atRiskCost)} />
            </div>

            <h3 className="font-black">賞味期限が近い・切れた在庫（{settings.warnDays}日以内）</h3>
            {alertLots.length === 0 ? (
              <Empty>期限が近い在庫はありません。</Empty>
            ) : (
              <Card className="space-y-2">
                {alertLots.map((x) => lotRow(x.lot, x.days))}
                <p className="pt-1 text-xs text-slate-500">
                  期限切れの在庫は販売できません。「廃棄する」で廃棄損として記録されます。期限が近いものは、値引き・セット販売・診察時の案内で先に売り切る対象です。
                </p>
              </Card>
            )}

            <h3 className="pt-2 font-black">発注点以下の商品（{lowStock.length}）</h3>
            {lowStock.length === 0 ? (
              <Empty>発注点を下回っている商品はありません。</Empty>
            ) : (
              <Card className="divide-y divide-slate-100 !py-1">
                {lowStock.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        現在庫 {stockOf(p.id)} 個 / 発注点 {p.reorderPoint} 個
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSheet({ kind: "receive", productId: p.id })}
                      className="shrink-0 rounded-full bg-sky-600 px-4 py-2 text-xs font-black text-white"
                    >
                      入庫
                    </button>
                  </div>
                ))}
              </Card>
            )}
          </>
        )}

        {/* ---------- 売上・履歴 ---------- */}
        {tab === "history" && (
          <>
            <h2 className="text-2xl font-black">売上・履歴</h2>
            <Card>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  aria-label="前の月"
                  onClick={() => setMonthOffset((v) => v - 1)}
                  className="rounded-full bg-slate-100 px-4 py-2 text-sm font-bold"
                >
                  ←
                </button>
                <p className="font-black">
                  {monthStart.getFullYear()}年{monthStart.getMonth() + 1}月
                </p>
                <button
                  type="button"
                  aria-label="次の月"
                  disabled={monthOffset >= 0}
                  onClick={() => setMonthOffset((v) => v + 1)}
                  className="rounded-full bg-slate-100 px-4 py-2 text-sm font-bold disabled:opacity-30"
                >
                  →
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <p className="text-xs text-slate-500">売上（税抜）</p>
                  <p className="text-lg font-black">{yen(monthRevenue)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">売上原価</p>
                  <p className="text-lg font-black">{yen(monthCogs)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">粗利（率）</p>
                  <p className="text-lg font-black text-emerald-700">
                    {yen(monthGross)}
                    <span className="ml-1 text-xs">{monthRevenue > 0 ? pct(monthGross / monthRevenue) : "-"}</span>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">廃棄損</p>
                  <p className={`text-lg font-black ${monthLoss > 0 ? "text-red-600" : ""}`}>{yen(monthLoss)}</p>
                </div>
              </div>
              <p className="mt-4 border-t border-slate-100 pt-3 text-sm font-black">
                廃棄損を引いた実質粗利：<span className={monthNet < 0 ? "text-red-600" : "text-emerald-700"}>{yen(monthNet)}</span>
              </p>
            </Card>

            <h3 className="font-black">商品別の粗利ランキング</h3>
            {ranking.length === 0 ? (
              <Empty>この月の販売はまだありません。</Empty>
            ) : (
              <Card className="divide-y divide-slate-100 !py-1">
                {ranking.map((r, index) => (
                  <div key={r.name + index} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold">
                        {index + 1}. {r.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {r.qty}個　売上 {yen(r.revenue)}
                      </p>
                    </div>
                    <p className="shrink-0 font-black text-emerald-700">{yen(r.profit)}</p>
                  </div>
                ))}
              </Card>
            )}

            <div className="flex items-center justify-between pt-2">
              <h3 className="font-black">入出庫の履歴</h3>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as "all" | MovementType)}
                aria-label="種別"
                className="rounded-xl bg-white p-2 text-sm ring-1 ring-black/10"
              >
                <option value="all">すべて</option>
                <option value="入庫">入庫</option>
                <option value="販売">販売</option>
                <option value="廃棄">廃棄</option>
                <option value="棚卸調整">棚卸調整</option>
              </select>
            </div>
            {shownMovements.length === 0 ? (
              <Empty>履歴はありません。</Empty>
            ) : (
              <Card className="divide-y divide-slate-100 !py-1">
                {shownMovements.map((m) => (
                  <div key={m.id} className="py-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge className={`shrink-0 ${MOVEMENT_BADGE[m.type]}`}>{m.type}</Badge>
                        <p className="break-words text-sm font-bold">{m.productName}</p>
                      </div>
                      <p className="shrink-0 text-sm font-black">
                        {m.qty > 0 && m.type === "棚卸調整" ? "+" : ""}
                        {m.qty}個
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {new Date(m.at).toLocaleString("ja-JP")}
                      {m.type === "販売" && `　売上 ${yen(m.revenue)}／粗利 ${yen(m.revenue - m.cost)}`}
                      {m.type === "入庫" && `　仕入 ${yen(m.cost)}`}
                      {m.type === "廃棄" && `　廃棄損 ${yen(m.cost)}`}
                      {m.note && `　${m.note}`}
                    </p>
                  </div>
                ))}
              </Card>
            )}
          </>
        )}

        {/* ---------- 設定 ---------- */}
        {tab === "settings" && (
          <>
            <h2 className="text-2xl font-black">設定</h2>
            <Card className="space-y-4">
              <h3 className="font-black">期限アラートの基準</h3>
              <label className="block text-sm font-bold">
                「注意」にする残り日数
                <select
                  value={settings.warnDays}
                  onChange={(e) => {
                    const warn = Number(e.target.value);
                    updateSettings({ warnDays: warn, dangerDays: Math.min(settings.dangerDays, warn) });
                  }}
                  className={`mt-2 font-normal ${FIELD}`}
                >
                  {[30, 45, 60, 90, 120, 180].map((n) => (
                    <option key={n} value={n}>
                      {n} 日以内
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-bold">
                「危険」にする残り日数
                <select
                  value={settings.dangerDays}
                  onChange={(e) => updateSettings({ dangerDays: Number(e.target.value) })}
                  className={`mt-2 font-normal ${FIELD}`}
                >
                  {[7, 14, 30, 45, 60]
                    .filter((n) => n <= settings.warnDays)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n} 日以内
                      </option>
                    ))}
                </select>
              </label>
            </Card>

            <Card className="space-y-3">
              <h3 className="font-black">データ</h3>
              <p className="text-xs text-slate-500">
                データはこの端末のブラウザに保存されています。定期的にバックアップを保存してください。
              </p>
              <button
                type="button"
                onClick={exportProductsCsv}
                className="w-full rounded-full bg-slate-100 p-3 text-sm font-bold"
              >
                商品一覧をCSVで保存（Excel用）
              </button>
              <button
                type="button"
                onClick={exportLotsCsv}
                className="w-full rounded-full bg-slate-100 p-3 text-sm font-bold"
              >
                ロット別在庫（期限つき）をCSVで保存
              </button>
              <button
                type="button"
                onClick={exportJson}
                className="w-full rounded-full bg-slate-100 p-3 text-sm font-bold"
              >
                バックアップを保存する（JSON）
              </button>
              <label className="block w-full cursor-pointer rounded-full bg-slate-100 p-3 text-center text-sm font-bold">
                バックアップから復元する
                <input type="file" accept=".json,application/json" onChange={importJson} className="sr-only" />
              </label>
              <button
                type="button"
                onClick={loadSample}
                className="w-full rounded-full p-3 text-sm font-bold text-emerald-700 ring-1 ring-emerald-200"
              >
                サンプルデータを追加する
              </button>
            </Card>
          </>
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 bottom-6 z-50 mx-auto max-w-sm rounded-full bg-slate-900 px-5 py-3 text-center text-sm font-bold text-white shadow-xl"
        >
          {toast}
        </div>
      )}

      {/* ---------- シート ---------- */}
      {sheet?.kind === "product" && (
        <Sheet title={sheet.id ? "商品を編集" : "商品を登録"} onClose={() => setSheet(null)}>
          <ProductForm
            key={sheet.id ?? "new"}
            initial={editingProduct}
            onSave={saveProduct}
            onDelete={sheet.id ? () => deleteProduct(sheet.id as string) : undefined}
          />
        </Sheet>
      )}

      {sheet?.kind === "receive" && (
        <Sheet title="入庫" onClose={() => setSheet(null)}>
          <ReceiveForm
            key={sheet.productId}
            products={products}
            defaultProductId={sheet.productId}
            onSave={receive}
          />
        </Sheet>
      )}

      {sheet?.kind === "sell" && (
        <Sheet title="販売" onClose={() => setSheet(null)}>
          <SellForm
            key={sheet.productId}
            products={products}
            lots={lots}
            defaultProductId={sheet.productId}
            onSave={sell}
          />
        </Sheet>
      )}

      {sheet?.kind === "adjust" && adjustingLot && (
        <Sheet title="棚卸（在庫数の修正）" onClose={() => setSheet(null)}>
          <AdjustForm
            key={adjustingLot.id}
            lot={adjustingLot}
            product={productById(adjustingLot.productId)}
            onSave={(counted) => adjustLot(adjustingLot, counted)}
          />
        </Sheet>
      )}
    </div>
  );
}