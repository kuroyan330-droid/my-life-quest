"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import Link from "next/link";

/* =========================================================
   型定義
========================================================= */

type Evaluator = "director" | "manager";
type Verdict = "◎" | "○" | "△" | "×";
type CandStatus = "書類選考中" | "面接予定" | "面接済み" | "内定" | "辞退" | "不採用";
type Tab = "candidates" | "evaluate" | "ranking" | "settings";
type SortKey = "total" | "director" | "manager" | "gap";

type Criterion = {
  id: string;
  label: string;
  hint: string; // 質問例・見るポイント
  weight: number; // 重み 1〜3
  key: boolean; // 重視項目（2点以下だと「要確認」）
};

type Rating = {
  scores: Record<string, number>; // 評価項目ID → 1〜5
  memo: string;
  verdict: Verdict | "";
};

type Candidate = {
  id: string;
  name: string;
  position: string;
  interviewDate: string;
  source: string;
  experience: string;
  availability: string;
  resumeMemo: string;
  status: CandStatus;
  ratings: Record<Evaluator, Rating>;
};

type CandidateInput = Omit<Candidate, "id" | "ratings">;

type AppData = {
  candidates: Candidate[];
  criteria: Criterion[];
  names: Record<Evaluator, string>;
};

/* =========================================================
   定数
========================================================= */

const STORAGE_KEY = "myLifeQuest_interview";
const BACKUP_KEY = "myLifeQuest_interview_backup";

const EVALUATORS: Evaluator[] = ["director", "manager"];
const DEFAULT_NAMES: Record<Evaluator, string> = { director: "院長", manager: "事務長" };

const POSITIONS = ["医師", "看護師", "医療事務・受付", "心理士・カウンセラー", "薬剤師", "検査・放射線技師", "その他"];

const STATUSES: CandStatus[] = ["書類選考中", "面接予定", "面接済み", "内定", "辞退", "不採用"];

const STATUS_BADGE: Record<CandStatus, string> = {
  書類選考中: "bg-slate-100 text-slate-700",
  面接予定: "bg-sky-100 text-sky-800",
  面接済み: "bg-amber-100 text-amber-800",
  内定: "bg-emerald-100 text-emerald-800",
  辞退: "bg-slate-200 text-slate-500",
  不採用: "bg-red-100 text-red-700",
};

const VERDICTS: { value: Verdict; label: string; active: string }[] = [
  { value: "◎", label: "ぜひ採用", active: "bg-emerald-600 text-white" },
  { value: "○", label: "採用", active: "bg-sky-600 text-white" },
  { value: "△", label: "保留", active: "bg-amber-500 text-white" },
  { value: "×", label: "見送り", active: "bg-red-600 text-white" },
];

const SCORE_LABEL: Record<number, string> = {
  1: "不十分",
  2: "やや不足",
  3: "標準",
  4: "良い",
  5: "非常に良い",
};

const SCORE_COLOR: Record<number, string> = {
  1: "bg-red-500 text-white",
  2: "bg-orange-400 text-white",
  3: "bg-slate-500 text-white",
  4: "bg-sky-500 text-white",
  5: "bg-emerald-500 text-white",
};

const DEFAULT_CRITERIA: Criterion[] = [
  {
    id: "c1",
    label: "傾聴姿勢",
    hint: "話を遮らず、うなずき・言い換えができるか。例：「患者さんの話をじっくり聴いて印象に残った場面は？」",
    weight: 3,
    key: true,
  },
  {
    id: "c2",
    label: "共感力・寄り添い",
    hint: "不安や悩みを抱えた患者さんへの向き合い方。例：「落ち込んだ患者さんにどう声をかけますか？」",
    weight: 3,
    key: true,
  },
  {
    id: "c3",
    label: "自費診療への理解・抵抗感のなさ",
    hint: "保険外メニューを案内することに抵抗がないか。例：「自費メニューを患者さんに説明する場面をどう感じますか？」",
    weight: 3,
    key: true,
  },
  {
    id: "c4",
    label: "統合医療・心療内科への関心",
    hint: "志望動機の深さ、学ぶ意欲。例：「なぜ統合医療・心療内科に興味を持ちましたか？」",
    weight: 2,
    key: false,
  },
  {
    id: "c5",
    label: "ITリテラシー",
    hint: "電子カルテ・予約システム・チャットツールへの慣れ。例：「普段使っているシステムや操作で得意なことは？」",
    weight: 2,
    key: false,
  },
  {
    id: "c6",
    label: "シフト柔軟性",
    hint: "土曜・夜間・曜日変更への対応可否。例：「開業直後は勤務日が変わる可能性がありますが対応できますか？」",
    weight: 2,
    key: false,
  },
  {
    id: "c7",
    label: "コミュニケーション・身だしなみ",
    hint: "受け答えの明るさ、第一印象、言葉遣い。",
    weight: 2,
    key: false,
  },
  {
    id: "c8",
    label: "チームワーク・協調性",
    hint: "少人数スタッフでの連携。例：「前職で意見が合わなかった時どうしましたか？」",
    weight: 2,
    key: false,
  },
  {
    id: "c9",
    label: "学習意欲・変化への柔軟性",
    hint: "立ち上げ期は業務が頻繁に変わる。例：「新しい手順を覚える時の工夫は？」",
    weight: 2,
    key: false,
  },
  {
    id: "c10",
    label: "誠実さ・守秘義務意識",
    hint: "心療内科は特に重要。SNSの使い方や個人情報の扱い方の考え方。",
    weight: 3,
    key: true,
  },
];

const INITIAL_DATA: AppData = {
  candidates: [],
  criteria: DEFAULT_CRITERIA,
  names: DEFAULT_NAMES,
};

/* =========================================================
   共通関数
========================================================= */

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}

function emptyRating(): Rating {
  return { scores: {}, memo: "", verdict: "" };
}

function normalizeRating(raw: unknown): Rating {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Rating>;
  const scores: Record<string, number> = {};
  if (r.scores && typeof r.scores === "object") {
    for (const [key, value] of Object.entries(r.scores)) {
      if (typeof value === "number" && value >= 1 && value <= 5) scores[key] = value;
    }
  }
  const verdict = VERDICTS.some((v) => v.value === r.verdict) ? (r.verdict as Verdict) : "";
  return { scores, memo: typeof r.memo === "string" ? r.memo : "", verdict };
}

function normalizeCandidate(raw: unknown): Candidate | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Partial<Candidate>;
  const ratings = (c.ratings ?? {}) as Partial<Record<Evaluator, unknown>>;
  return {
    id: c.id ? String(c.id) : newId(),
    name: c.name ?? "名前未入力",
    position: c.position ?? POSITIONS[0],
    interviewDate: c.interviewDate ?? "",
    source: c.source ?? "",
    experience: c.experience ?? "",
    availability: c.availability ?? "",
    resumeMemo: c.resumeMemo ?? "",
    status: c.status && STATUSES.includes(c.status) ? c.status : "面接予定",
    ratings: {
      director: normalizeRating(ratings.director),
      manager: normalizeRating(ratings.manager),
    },
  };
}

function normalizeCriterion(raw: unknown): Criterion | null {
  if (!raw || typeof raw !== "object") return null;
  const k = raw as Partial<Criterion>;
  if (!k.label) return null;
  const weight = typeof k.weight === "number" ? Math.min(3, Math.max(1, Math.round(k.weight))) : 2;
  return {
    id: k.id ? String(k.id) : newId(),
    label: String(k.label),
    hint: k.hint ?? "",
    weight,
    key: Boolean(k.key),
  };
}

function normalizeData(raw: unknown): AppData {
  if (!raw || typeof raw !== "object") throw new Error("データ形式が正しくありません");
  const data = raw as Partial<AppData>;
  if (!Array.isArray(data.candidates)) throw new Error("候補者一覧がありません");

  const criteria = Array.isArray(data.criteria)
    ? data.criteria.map(normalizeCriterion).filter((k): k is Criterion => k !== null)
    : DEFAULT_CRITERIA;

  return {
    candidates: data.candidates.map(normalizeCandidate).filter((c): c is Candidate => c !== null),
    criteria: criteria.length > 0 ? criteria : DEFAULT_CRITERIA,
    names: { ...DEFAULT_NAMES, ...(data.names ?? {}) },
  };
}

// 重み付き平均（5点満点）。未採点なら null
function weightedAverage(rating: Rating, criteria: Criterion[]): number | null {
  let sum = 0;
  let weights = 0;
  for (const k of criteria) {
    const score = rating.scores[k.id];
    if (score) {
      sum += score * k.weight;
      weights += k.weight;
    }
  }
  return weights > 0 ? sum / weights : null;
}

function scoredCount(rating: Rating, criteria: Criterion[]) {
  return criteria.filter((k) => rating.scores[k.id]).length;
}

type Metrics = {
  director: number | null;
  manager: number | null;
  total: number | null;
  gap: number | null;
  flags: string[];
};

function getMetrics(c: Candidate, criteria: Criterion[]): Metrics {
  const director = weightedAverage(c.ratings.director, criteria);
  const manager = weightedAverage(c.ratings.manager, criteria);
  const values = [director, manager].filter((v): v is number => v !== null);
  const total = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const gap = director !== null && manager !== null ? Math.abs(director - manager) : null;
  const flags = criteria
    .filter(
      (k) =>
        k.key &&
        EVALUATORS.some((ev) => {
          const s = c.ratings[ev].scores[k.id];
          return s !== undefined && s <= 2;
        })
    )
    .map((k) => k.label);
  return { director, manager, total, gap, flags };
}

function fmt(value: number | null) {
  return value === null ? "—" : value.toFixed(2);
}

function csvCell(value: string | number) {
  return `"${String(value).replace(/"/g, '""')}"`;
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
    <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
      {children}
    </p>
  );
}

function Badge({ children, className }: { children: ReactNode; className: string }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${className}`}>
      {children}
    </span>
  );
}

function ProgressBar({ value, max }: { value: number; max: number }) {
  const percent = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-200">
      <div
        className="h-full rounded-full bg-emerald-500 transition-all duration-300"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function Modal({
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

const FIELD = "w-full rounded-xl bg-slate-100 p-3 text-base font-normal";

/* =========================================================
   候補者フォーム
========================================================= */

function CandidateForm({
  initial,
  onSave,
}: {
  initial?: Candidate;
  onSave: (input: CandidateInput) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [position, setPosition] = useState(initial?.position ?? POSITIONS[0]);
  const [interviewDate, setInterviewDate] = useState(initial?.interviewDate ?? "");
  const [source, setSource] = useState(initial?.source ?? "");
  const [experience, setExperience] = useState(initial?.experience ?? "");
  const [availability, setAvailability] = useState(initial?.availability ?? "");
  const [resumeMemo, setResumeMemo] = useState(initial?.resumeMemo ?? "");
  const [status, setStatus] = useState<CandStatus>(initial?.status ?? "面接予定");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      position,
      interviewDate,
      source: source.trim(),
      experience: experience.trim(),
      availability: availability.trim(),
      resumeMemo: resumeMemo.trim(),
      status,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <label className="block text-sm font-bold">
        氏名（またはイニシャル）
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="例：山田 花子"
          className={`mt-2 ${FIELD}`}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">
          職種
          <select value={position} onChange={(e) => setPosition(e.target.value)} className={`mt-2 ${FIELD}`}>
            {POSITIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-bold">
          面接日
          <input
            type="date"
            value={interviewDate}
            onChange={(e) => setInterviewDate(e.target.value)}
            className={`mt-2 ${FIELD}`}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">
          経験年数
          <input
            value={experience}
            onChange={(e) => setExperience(e.target.value)}
            placeholder="例：看護師8年"
            className={`mt-2 ${FIELD}`}
          />
        </label>
        <label className="block text-sm font-bold">
          応募経路
          <input
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="例：紹介・求人媒体"
            className={`mt-2 ${FIELD}`}
          />
        </label>
      </div>
      <label className="block text-sm font-bold">
        希望勤務（曜日・時間・開始時期）
        <input
          value={availability}
          onChange={(e) => setAvailability(e.target.value)}
          placeholder="例：週4・平日のみ・3月から"
          className={`mt-2 ${FIELD}`}
        />
      </label>
      <label className="block text-sm font-bold">
        履歴書メモ（書類選考で気づいた点）
        <textarea
          value={resumeMemo}
          onChange={(e) => setResumeMemo(e.target.value)}
          rows={3}
          className={`mt-2 ${FIELD}`}
        />
      </label>
      <label className="block text-sm font-bold">
        選考状況
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as CandStatus)}
          className={`mt-2 ${FIELD}`}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="w-full rounded-full bg-emerald-600 p-4 font-black text-white">
        {initial ? "変更を保存する" : "候補者を追加する"}
      </button>
    </form>
  );
}

/* =========================================================
   メイン画面
========================================================= */

export default function InterviewPage() {
  const [data, setData] = useState<AppData>(INITIAL_DATA);
  const [isLoaded, setIsLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>("candidates");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [evaluator, setEvaluator] = useState<Evaluator>("director");
  const [form, setForm] = useState<{ id: string | null } | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | CandStatus>("all");
  const [positionFilter, setPositionFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("total");
  const [compareIds, setCompareIds] = useState<string[]>([]);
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

  const { candidates, criteria, names } = data;

  /* ---------- 更新処理 ---------- */
  const updateCandidate = (id: string, change: (c: Candidate) => Candidate) => {
    setData((prev) => ({
      ...prev,
      candidates: prev.candidates.map((c) => (c.id === id ? change(c) : c)),
    }));
  };

  const updateRating = (id: string, ev: Evaluator, change: (r: Rating) => Rating) => {
    updateCandidate(id, (c) => ({ ...c, ratings: { ...c.ratings, [ev]: change(c.ratings[ev]) } }));
  };

  const setScore = (id: string, ev: Evaluator, criterionId: string, value: number) => {
    updateRating(id, ev, (r) => {
      const scores = { ...r.scores };
      if (scores[criterionId] === value) delete scores[criterionId]; // もう一度タップで解除
      else scores[criterionId] = value;
      return { ...r, scores };
    });
  };

  const saveCandidate = (input: CandidateInput) => {
    const editingId = form?.id ?? null;
    if (editingId) {
      updateCandidate(editingId, (c) => ({ ...c, ...input }));
      setToast("変更を保存しました。");
    } else {
      const candidate: Candidate = {
        id: newId(),
        ...input,
        ratings: { director: emptyRating(), manager: emptyRating() },
      };
      setData((prev) => ({ ...prev, candidates: [...prev.candidates, candidate] }));
      setToast("候補者を追加しました。");
    }
    setForm(null);
  };

  const removeCandidate = (c: Candidate) => {
    if (!window.confirm(`「${c.name}」とその評価をすべて削除しますか？\nこの操作は取り消せません。`)) return;
    setData((prev) => ({ ...prev, candidates: prev.candidates.filter((x) => x.id !== c.id) }));
    setCompareIds((prev) => prev.filter((id) => id !== c.id));
    if (selectedId === c.id) setSelectedId(null);
    setToast("削除しました。");
  };

  const startEvaluation = (id: string, ev?: Evaluator) => {
    setSelectedId(id);
    if (ev) setEvaluator(ev);
    setTab("evaluate");
    window.scrollTo({ top: 0 });
  };

  const updateCriterion = (id: string, patch: Partial<Criterion>) => {
    setData((prev) => ({
      ...prev,
      criteria: prev.criteria.map((k) => (k.id === id ? { ...k, ...patch } : k)),
    }));
  };

  const addCriterion = () => {
    setData((prev) => ({
      ...prev,
      criteria: [...prev.criteria, { id: newId(), label: "新しい評価項目", hint: "", weight: 2, key: false }],
    }));
  };

  const removeCriterion = (k: Criterion) => {
    if (criteria.length <= 1) {
      window.alert("評価項目は最低1つ必要です。");
      return;
    }
    if (!window.confirm(`評価項目「${k.label}」を削除しますか？\nこの項目の採点は集計から外れます。`)) return;
    setData((prev) => ({ ...prev, criteria: prev.criteria.filter((x) => x.id !== k.id) }));
  };

  /* ---------- バックアップ ---------- */
  const download = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportJson = () => download(JSON.stringify(data, null, 2), "interview-backup.json", "application/json");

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
  const rows = candidates.map((c) => ({ c, m: getMetrics(c, criteria) }));

  const sortValue = (r: (typeof rows)[number]) =>
    sortKey === "total"
      ? r.m.total
      : sortKey === "director"
        ? r.m.director
        : sortKey === "manager"
          ? r.m.manager
          : r.m.gap;

  const ranked = rows
    .filter((r) => positionFilter === "all" || r.c.position === positionFilter)
    .filter((r) => r.m.total !== null)
    .sort((a, b) => (sortValue(b) ?? -1) - (sortValue(a) ?? -1));

  const unrated = rows.filter(
    (r) => r.m.total === null && (positionFilter === "all" || r.c.position === positionFilter)
  );

  const rankOf = (index: number) => {
    let i = index;
    const value = sortValue(ranked[index]);
    while (i > 0 && sortValue(ranked[i - 1]) === value) i--;
    return i + 1;
  };

  const effectiveCompare =
    compareIds.filter((id) => ranked.some((r) => r.c.id === id)).length > 0
      ? compareIds.filter((id) => ranked.some((r) => r.c.id === id))
      : ranked.slice(0, 3).map((r) => r.c.id);
  const compareRows = effectiveCompare
    .map((id) => rows.find((r) => r.c.id === id))
    .filter((r): r is (typeof rows)[number] => r !== undefined);

  const toggleCompare = (id: string) => {
    const base = effectiveCompare;
    if (base.includes(id)) {
      setCompareIds(base.filter((x) => x !== id));
    } else if (base.length >= 4) {
      setToast("比較できるのは4人までです。");
    } else {
      setCompareIds([...base, id]);
    }
  };

  const exportCsv = () => {
    const header = [
      "順位",
      "氏名",
      "職種",
      "選考状況",
      `${names.director}平均`,
      `${names.manager}平均`,
      "総合",
      "評価差",
      `${names.director}判定`,
      `${names.manager}判定`,
      "要確認項目",
      ...criteria.flatMap((k) => [`${k.label}（${names.director}）`, `${k.label}（${names.manager}）`]),
      `${names.director}メモ`,
      `${names.manager}メモ`,
    ];
    const lines = [header.map(csvCell).join(",")];
    const all = [...ranked, ...unrated];
    all.forEach((r, index) => {
      const rank = index < ranked.length ? rankOf(index) : "";
      lines.push(
        [
          rank,
          r.c.name,
          r.c.position,
          r.c.status,
          fmt(r.m.director),
          fmt(r.m.manager),
          fmt(r.m.total),
          fmt(r.m.gap),
          r.c.ratings.director.verdict,
          r.c.ratings.manager.verdict,
          r.m.flags.join("・"),
          ...criteria.flatMap((k) => [
            r.c.ratings.director.scores[k.id] ?? "",
            r.c.ratings.manager.scores[k.id] ?? "",
          ]),
          r.c.ratings.director.memo,
          r.c.ratings.manager.memo,
        ]
          .map(csvCell)
          .join(",")
      );
    });
    // Excelで文字化けしないようにBOMを付ける
    download("\uFEFF" + lines.join("\r\n"), "interview-ranking.csv", "text/csv;charset=utf-8");
  };

  const selected = selectedId ? candidates.find((c) => c.id === selectedId) : undefined;
  const editing = form?.id ? candidates.find((c) => c.id === form.id) : undefined;

  const filteredCandidates = candidates.filter(
    (c) =>
      (statusFilter === "all" || c.status === statusFilter) &&
      (positionFilter === "all" || c.position === positionFilter) &&
      (!search.trim() || c.name.includes(search.trim()))
  );

  const tabs: { key: Tab; label: string }[] = [
    { key: "candidates", label: `候補者（${candidates.length}）` },
    { key: "evaluate", label: "面接評価" },
    { key: "ranking", label: "比較・ランキング" },
    { key: "settings", label: "設定" },
  ];

  const positionFilterSelect = (
    <select
      value={positionFilter}
      onChange={(e) => setPositionFilter(e.target.value)}
      aria-label="職種で絞り込み"
      className="rounded-full bg-white px-4 py-2 text-sm font-bold ring-1 ring-black/10"
    >
      <option value="all">すべての職種</option>
      {POSITIONS.map((p) => (
        <option key={p} value={p}>
          {p}
        </option>
      ))}
    </select>
  );

  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900">
      {/* ---------- ヘッダー ---------- */}
      <header className="sticky top-0 z-20 bg-slate-950 text-white">
        <div className="mx-auto max-w-5xl px-4 pt-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold tracking-widest text-slate-400">CLINIC OPENING PROJECT</p>
              <p className="text-base font-black">採用面接評価シート</p>
            </div>
            <Link href="/" className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold">
              ← ホームへ
            </Link>
          </div>
          <nav className="mt-3 grid grid-cols-4 gap-1">
            {tabs.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-current={tab === item.key ? "page" : undefined}
                onClick={() => {
                  setTab(item.key);
                  window.scrollTo({ top: 0 });
                }}
                className={`rounded-t-xl px-1 py-3 text-xs font-black sm:text-sm ${
                  tab === item.key ? "bg-slate-100 text-slate-950" : "text-slate-400"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 pb-24 pt-4">
        {/* =================== 候補者一覧 =================== */}
        {tab === "candidates" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setForm({ id: null })}
                className="rounded-full bg-slate-900 px-6 py-3 text-sm font-black text-white"
              >
                ＋ 候補者を追加
              </button>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="名前で検索"
                aria-label="名前で検索"
                className="min-w-0 flex-1 rounded-full bg-white px-4 py-3 text-sm ring-1 ring-black/10"
              />
              {positionFilterSelect}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | CandStatus)}
                aria-label="選考状況で絞り込み"
                className="rounded-full bg-white px-4 py-2 text-sm font-bold ring-1 ring-black/10"
              >
                <option value="all">すべての状況</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {candidates.length === 0 ? (
              <Empty>まだ候補者がいません。「＋ 候補者を追加」から登録してください。</Empty>
            ) : filteredCandidates.length === 0 ? (
              <Empty>条件に合う候補者がいません。</Empty>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {filteredCandidates.map((c) => (
                  <article key={c.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-xl font-black">{c.name}</p>
                        <p className="text-sm text-slate-500">
                          {c.position}
                          {c.experience && `　${c.experience}`}
                        </p>
                      </div>
                      <select
                        value={c.status}
                        onChange={(e) =>
                          updateCandidate(c.id, (x) => ({ ...x, status: e.target.value as CandStatus }))
                        }
                        aria-label="選考状況"
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${STATUS_BADGE[c.status]}`}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    <dl className="mt-2 space-y-0.5 text-xs text-slate-500">
                      {c.interviewDate && <div>面接日：{c.interviewDate}</div>}
                      {c.availability && <div>希望勤務：{c.availability}</div>}
                      {c.source && <div>応募経路：{c.source}</div>}
                    </dl>
                    {c.resumeMemo && (
                      <p className="mt-2 line-clamp-2 whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                        {c.resumeMemo}
                      </p>
                    )}

                    <div className="mt-3 space-y-2">
                      {EVALUATORS.map((ev) => {
                        const count = scoredCount(c.ratings[ev], criteria);
                        return (
                          <button
                            key={ev}
                            type="button"
                            onClick={() => startEvaluation(c.id, ev)}
                            className="block w-full rounded-xl bg-slate-50 p-3 text-left active:bg-slate-100"
                          >
                            <div className="flex justify-between text-xs font-bold">
                              <span>
                                {names[ev]}の採点 {c.ratings[ev].verdict && `（${c.ratings[ev].verdict}）`}
                              </span>
                              <span className="text-slate-500">
                                {count} / {criteria.length}
                              </span>
                            </div>
                            <div className="mt-1.5">
                              <ProgressBar value={count} max={criteria.length} />
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => startEvaluation(c.id)}
                        className="flex-1 rounded-full bg-emerald-600 p-3 text-sm font-black text-white"
                      >
                        面接評価をする
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ id: c.id })}
                        className="rounded-full bg-slate-100 px-4 text-sm font-bold"
                      >
                        編集
                      </button>
                      <button
                        type="button"
                        onClick={() => removeCandidate(c)}
                        className="rounded-full px-4 text-sm font-bold text-red-600 ring-1 ring-red-200"
                      >
                        削除
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}

        {/* =================== 面接評価 =================== */}
        {tab === "evaluate" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedId ?? ""}
                onChange={(e) => setSelectedId(e.target.value || null)}
                aria-label="評価する候補者"
                className="min-w-0 flex-1 rounded-full bg-white px-5 py-3 text-base font-black ring-1 ring-black/10"
              >
                <option value="">候補者を選んでください</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{c.position}）
                  </option>
                ))}
              </select>
            </div>

            {!selected ? (
              <Empty>
                {candidates.length === 0
                  ? "先に「候補者」タブで候補者を追加してください。"
                  : "評価する候補者を選んでください。"}
              </Empty>
            ) : (
              <>
                {/* 評価者の切り替え */}
                <div className="grid grid-cols-2 gap-2">
                  {EVALUATORS.map((ev) => (
                    <button
                      key={ev}
                      type="button"
                      aria-pressed={evaluator === ev}
                      onClick={() => setEvaluator(ev)}
                      className={`rounded-2xl p-4 text-center font-black ${
                        evaluator === ev ? "bg-slate-900 text-white" : "bg-white ring-1 ring-black/10"
                      }`}
                    >
                      {names[ev]}の評価
                      <span className="block text-xs font-bold opacity-70">
                        {scoredCount(selected.ratings[ev], criteria)} / {criteria.length} 項目
                      </span>
                    </button>
                  ))}
                </div>

                {(() => {
                  const rating = selected.ratings[evaluator];
                  const avg = weightedAverage(rating, criteria);
                  const metrics = getMetrics(selected, criteria);
                  return (
                    <>
                      <Card className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-xl font-black">{selected.name}</p>
                          <p className="text-sm text-slate-500">
                            {selected.position}
                            {selected.experience && `　${selected.experience}`}
                          </p>
                          {selected.availability && (
                            <p className="text-xs text-slate-500">希望勤務：{selected.availability}</p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-xs font-bold text-slate-500">{names[evaluator]}の平均（重み付き）</p>
                          <p className="text-4xl font-black">
                            {fmt(avg)}
                            <span className="text-sm text-slate-400"> / 5</span>
                          </p>
                        </div>
                      </Card>

                      {selected.resumeMemo && (
                        <div className="whitespace-pre-wrap break-words rounded-xl bg-white p-4 text-sm text-slate-600 ring-1 ring-black/5">
                          <p className="mb-1 text-xs font-bold text-slate-500">履歴書メモ</p>
                          {selected.resumeMemo}
                        </div>
                      )}

                      {metrics.flags.length > 0 && (
                        <p className="rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700">
                          要確認：{metrics.flags.join("・")} が2点以下です（どちらかの評価者）
                        </p>
                      )}

                      <div className="grid gap-3 md:grid-cols-2">
                        {criteria.map((k) => {
                          const value = rating.scores[k.id];
                          return (
                            <section key={k.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-black">{k.label}</h3>
                                <Badge className="bg-slate-100 text-slate-600">重み ×{k.weight}</Badge>
                                {k.key && <Badge className="bg-purple-100 text-purple-800">重視</Badge>}
                              </div>
                              {k.hint && <p className="mt-1 break-words text-xs text-slate-500">{k.hint}</p>}
                              <div className="mt-3 grid grid-cols-5 gap-1.5">
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <button
                                    key={n}
                                    type="button"
                                    aria-pressed={value === n}
                                    aria-label={`${k.label} ${n}点 ${SCORE_LABEL[n]}`}
                                    onClick={() => setScore(selected.id, evaluator, k.id, n)}
                                    className={`flex min-h-16 flex-col items-center justify-center rounded-xl text-2xl font-black transition-colors ${
                                      value === n ? SCORE_COLOR[n] : "bg-slate-100 text-slate-700 active:bg-slate-200"
                                    }`}
                                  >
                                    {n}
                                    <span className="text-[9px] font-bold leading-tight opacity-80">
                                      {SCORE_LABEL[n]}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </section>
                          );
                        })}
                      </div>

                      <Card className="space-y-4">
                        <div>
                          <p className="mb-2 text-sm font-black">{names[evaluator]}の総合判定</p>
                          <div className="grid grid-cols-4 gap-2">
                            {VERDICTS.map((v) => (
                              <button
                                key={v.value}
                                type="button"
                                aria-pressed={rating.verdict === v.value}
                                onClick={() =>
                                  updateRating(selected.id, evaluator, (r) => ({
                                    ...r,
                                    verdict: r.verdict === v.value ? "" : v.value,
                                  }))
                                }
                                className={`rounded-xl p-3 text-center font-black ${
                                  rating.verdict === v.value ? v.active : "bg-slate-100"
                                }`}
                              >
                                <span className="block text-2xl">{v.value}</span>
                                <span className="text-xs font-bold">{v.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                        <label className="block text-sm font-black">
                          {names[evaluator]}のメモ（印象・気になった発言・懸念点）
                          <textarea
                            value={rating.memo}
                            onChange={(e) =>
                              updateRating(selected.id, evaluator, (r) => ({ ...r, memo: e.target.value }))
                            }
                            rows={5}
                            className={`mt-2 ${FIELD}`}
                          />
                        </label>
                        <p className="text-xs text-slate-500">入力内容は自動で保存されます。</p>
                      </Card>

                      <button
                        type="button"
                        onClick={() => setTab("ranking")}
                        className="w-full rounded-full bg-slate-900 p-4 font-black text-white"
                      >
                        比較・ランキングを見る
                      </button>
                    </>
                  );
                })()}
              </>
            )}
          </>
        )}

        {/* =================== 比較・ランキング =================== */}
        {tab === "ranking" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {positionFilterSelect}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["total", "総合"],
                    ["director", names.director],
                    ["manager", names.manager],
                    ["gap", "評価差が大きい順"],
                  ] as [SortKey, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={sortKey === key}
                    onClick={() => setSortKey(key)}
                    className={`rounded-full px-4 py-2 text-xs font-bold ${
                      sortKey === key ? "bg-slate-900 text-white" : "bg-white ring-1 ring-black/10"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={exportCsv}
                className="ml-auto rounded-full bg-white px-4 py-2 text-xs font-bold ring-1 ring-black/10"
              >
                CSVで保存
              </button>
            </div>

            {ranked.length === 0 ? (
              <Empty>採点済みの候補者がいません。「面接評価」タブで採点するとここに表示されます。</Empty>
            ) : (
              <Card className="overflow-x-auto !p-0">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                      <th className="p-3">順位</th>
                      <th className="p-3">候補者</th>
                      <th className="p-3 text-center">{names.director}</th>
                      <th className="p-3 text-center">{names.manager}</th>
                      <th className="p-3 text-center">総合</th>
                      <th className="p-3 text-center">評価差</th>
                      <th className="p-3 text-center">比較</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ranked.map((r, index) => {
                      const split = r.m.gap !== null && r.m.gap >= 1;
                      return (
                        <tr key={r.c.id}>
                          <td className="p-3 text-center text-xl font-black">{rankOf(index)}</td>
                          <td className="p-3">
                            <button
                              type="button"
                              onClick={() => startEvaluation(r.c.id)}
                              className="text-left"
                            >
                              <span className="block break-words font-black">{r.c.name}</span>
                              <span className="block text-xs text-slate-500">
                                {r.c.position}
                                <Badge className={`ml-2 ${STATUS_BADGE[r.c.status]}`}>{r.c.status}</Badge>
                              </span>
                              {r.m.flags.length > 0 && (
                                <span className="mt-1 block text-xs font-bold text-red-600">
                                  要確認：{r.m.flags.join("・")}
                                </span>
                              )}
                            </button>
                          </td>
                          <td className="p-3 text-center">
                            <span className="block text-lg font-black">{fmt(r.m.director)}</span>
                            <span className="text-xs text-slate-500">{r.c.ratings.director.verdict || "—"}</span>
                          </td>
                          <td className="p-3 text-center">
                            <span className="block text-lg font-black">{fmt(r.m.manager)}</span>
                            <span className="text-xs text-slate-500">{r.c.ratings.manager.verdict || "—"}</span>
                          </td>
                          <td className="p-3 text-center text-xl font-black text-emerald-700">
                            {fmt(r.m.total)}
                          </td>
                          <td className="p-3 text-center">
                            {r.m.gap === null ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <Badge
                                className={split ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-600"}
                              >
                                {split ? "割れ " : ""}
                                {r.m.gap.toFixed(2)}
                              </Badge>
                            )}
                          </td>
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`${r.c.name}を横並び比較に含める`}
                              checked={effectiveCompare.includes(r.c.id)}
                              onChange={() => toggleCompare(r.c.id)}
                              className="h-6 w-6 accent-emerald-600"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            )}

            {unrated.length > 0 && (
              <p className="text-xs text-slate-500">
                未採点：{unrated.map((r) => r.c.name).join("、")}
              </p>
            )}
            <p className="text-xs text-slate-500">
              平均は評価項目の重みを反映した5点満点です。総合は両者の平均（片方のみ採点済みの場合はその点数）。
              評価差1.0以上は「割れ」と表示します。
            </p>

            {/* ---------- 横並び比較 ---------- */}
            {compareRows.length > 0 && (
              <>
                <h2 className="pt-2 text-lg font-black">横並び比較（最大4人）</h2>
                <Card className="overflow-x-auto !p-0">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-left text-xs">
                        <th className="p-3 text-slate-500">評価項目</th>
                        {compareRows.map((r) => (
                          <th key={r.c.id} className="p-3 text-center">
                            <span className="block break-words font-black">{r.c.name}</span>
                            <span className="text-slate-500">総合 {fmt(r.m.total)}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {criteria.map((k) => (
                        <tr key={k.id}>
                          <td className="p-3 text-xs font-bold">
                            {k.label}
                            {k.key && <span className="ml-1 text-purple-700">★</span>}
                          </td>
                          {compareRows.map((r) => {
                            const d = r.c.ratings.director.scores[k.id];
                            const m = r.c.ratings.manager.scores[k.id];
                            const wide = d !== undefined && m !== undefined && Math.abs(d - m) >= 2;
                            return (
                              <td key={r.c.id} className="p-2">
                                <div
                                  className={`flex justify-center gap-1.5 rounded-xl p-1 ${
                                    wide ? "ring-2 ring-orange-400" : ""
                                  }`}
                                >
                                  {[d, m].map((score, i) => (
                                    <span
                                      key={i}
                                      title={names[EVALUATORS[i]]}
                                      className={`flex h-9 w-12 items-center justify-center rounded-lg text-sm font-black ${
                                        score ? SCORE_COLOR[score] : "bg-slate-100 text-slate-400"
                                      }`}
                                    >
                                      <span className="mr-1 text-[10px] font-bold opacity-80">
                                        {names[EVALUATORS[i]].slice(0, 1)}
                                      </span>
                                      {score ?? "–"}
                                    </span>
                                  ))}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
                <p className="text-xs text-slate-500">
                  ★は重視項目、オレンジの枠は2点以上評価が離れている項目です（左：{names.director}／右：{names.manager}）。
                </p>

                <div className="grid gap-3 md:grid-cols-2">
                  {compareRows.map((r) => (
                    <Card key={r.c.id} className="space-y-3">
                      <p className="break-words font-black">{r.c.name}のメモ</p>
                      {EVALUATORS.map((ev) => (
                        <div key={ev} className="rounded-xl bg-slate-50 p-3">
                          <p className="text-xs font-bold text-slate-500">
                            {names[ev]}　判定：{r.c.ratings[ev].verdict || "—"}
                          </p>
                          <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                            {r.c.ratings[ev].memo || "メモなし"}
                          </p>
                        </div>
                      ))}
                    </Card>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* =================== 設定 =================== */}
        {tab === "settings" && (
          <>
            <Card className="space-y-3">
              <h2 className="font-black">評価者の名前</h2>
              <div className="grid grid-cols-2 gap-3">
                {EVALUATORS.map((ev, index) => (
                  <label key={ev} className="block text-sm font-bold">
                    評価者{index + 1}
                    <input
                      value={names[ev]}
                      onChange={(e) =>
                        setData((prev) => ({ ...prev, names: { ...prev.names, [ev]: e.target.value } }))
                      }
                      onBlur={(e) => {
                        if (!e.target.value.trim()) {
                          setData((prev) => ({ ...prev, names: { ...prev.names, [ev]: DEFAULT_NAMES[ev] } }));
                        }
                      }}
                      className={`mt-2 ${FIELD}`}
                    />
                  </label>
                ))}
              </div>
            </Card>

            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-black">評価項目（{criteria.length}）</h2>
                <button
                  type="button"
                  onClick={addCriterion}
                  className="rounded-full bg-slate-900 px-4 py-2 text-xs font-black text-white"
                >
                  ＋ 項目を追加
                </button>
              </div>
              <p className="text-xs text-slate-500">
                重みは平均点への影響度です（×3が最も重要）。「重視」にした項目は、2点以下が付くと
                ランキングに「要確認」と表示されます。
              </p>
              <div className="space-y-3">
                {criteria.map((k) => (
                  <div key={k.id} className="space-y-2 rounded-xl bg-slate-50 p-3">
                    <input
                      value={k.label}
                      aria-label="評価項目名"
                      onChange={(e) => updateCriterion(k.id, { label: e.target.value })}
                      className="w-full rounded-xl bg-white p-3 text-base font-bold"
                    />
                    <textarea
                      value={k.hint}
                      aria-label="質問例・見るポイント"
                      onChange={(e) => updateCriterion(k.id, { hint: e.target.value })}
                      rows={2}
                      placeholder="質問例・見るポイント"
                      className="w-full rounded-xl bg-white p-3 text-sm"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-sm font-bold">
                        重み
                        <select
                          value={k.weight}
                          onChange={(e) => updateCriterion(k.id, { weight: Number(e.target.value) })}
                          className="rounded-xl bg-white p-2 text-base font-normal"
                        >
                          {[1, 2, 3].map((n) => (
                            <option key={n} value={n}>
                              ×{n}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-2 text-sm font-bold">
                        <input
                          type="checkbox"
                          checked={k.key}
                          onChange={(e) => updateCriterion(k.id, { key: e.target.checked })}
                          className="h-5 w-5 accent-purple-600"
                        />
                        重視項目
                      </label>
                      <button
                        type="button"
                        onClick={() => removeCriterion(k)}
                        className="ml-auto rounded-full px-4 py-2 text-xs font-bold text-red-600 ring-1 ring-red-200"
                      >
                        削除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("評価項目を初期設定に戻しますか？\n（候補者の採点データは残りますが、項目が変わると集計に反映されない採点が出ます）")) {
                    setData((prev) => ({ ...prev, criteria: DEFAULT_CRITERIA }));
                    setToast("評価項目を初期設定に戻しました。");
                  }
                }}
                className="w-full rounded-full bg-slate-100 p-3 text-sm font-bold"
              >
                評価項目を初期設定に戻す
              </button>
            </Card>

            <Card className="space-y-3">
              <h2 className="font-black">データのバックアップ</h2>
              <p className="text-xs text-slate-500">
                データは、この端末のブラウザに保存されています。タブレットとPCで共有したい場合は、
                バックアップを保存して別の端末で復元してください。応募者の個人情報を含むため、
                ファイルの取り扱いにご注意ください。
              </p>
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
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm("すべての候補者と評価を削除しますか？\nこの操作は取り消せません。") &&
                    window.confirm("本当に削除してよろしいですか？（先にバックアップを保存することをおすすめします）")
                  ) {
                    setData((prev) => ({ ...prev, candidates: [] }));
                    setSelectedId(null);
                    setCompareIds([]);
                    setToast("候補者データを削除しました。");
                  }
                }}
                className="w-full rounded-full p-3 text-sm font-bold text-red-600 ring-1 ring-red-200"
              >
                候補者データをすべて削除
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

      {form && (
        <Modal title={form.id ? "候補者を編集" : "候補者を追加"} onClose={() => setForm(null)}>
          <CandidateForm key={form.id ?? "new"} initial={editing} onSave={saveCandidate} />
        </Modal>
      )}
    </div>
  );
}