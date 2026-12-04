"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";

/* =========================================================
   型定義・定数
========================================================= */

const STORAGE_KEY = "myLifeQuest_shiftSim";

const ROLES = ["医師", "看護師", "カウンセラー", "管理栄養士", "医療事務"] as const;
type Role = (typeof ROLES)[number];
type Employment = "常勤" | "パート";
type FillMode = "fair" | "cost";
type Tab = "summary" | "shift" | "fairness" | "staff" | "settings";
type DateFlag = "closed" | "holiday";

const SLOT_COUNT = 3;
const DOW_LABELS = ["月", "火", "水", "木", "金", "土", "日"];

const ROLE_BADGE: Record<Role, string> = {
  医師: "bg-purple-100 text-purple-800",
  看護師: "bg-sky-100 text-sky-800",
  カウンセラー: "bg-emerald-100 text-emerald-800",
  管理栄養士: "bg-orange-100 text-orange-800",
  医療事務: "bg-slate-200 text-slate-700",
};

const ROLE_BAR: Record<Role, string> = {
  医師: "bg-purple-500",
  看護師: "bg-sky-500",
  カウンセラー: "bg-emerald-500",
  管理栄養士: "bg-orange-500",
  医療事務: "bg-slate-500",
};

// 0:対象外 1:充足 2:不足 3:過剰
const STATUS_COLOR = ["bg-slate-200", "bg-emerald-500", "bg-red-500", "bg-amber-400"];

type SlotDef = { id: string; name: string; start: string; end: string };

type Staff = {
  id: string;
  name: string;
  role: Role;
  employment: Employment;
  monthlyPay: number; // 常勤：月給
  hourlyWage: number; // パート：時給
  contractedHours: number; // 常勤：月の所定労働時間
  commute: number; // 交通費（1出勤日あたり）
  insured: boolean; // 社会保険（事業主負担）の対象か
  countInLabor: boolean; // 人件費率の計算に含めるか（院長などは外せる）
  excludeFairness: boolean; // 公平性の集計から外すか
  availability: boolean[][]; // [曜日(月=0)][時間帯]
};

type NeedMap = Record<Role, number[][]>; // need[職種][曜日][時間帯]

type Settings = {
  salesTarget: number;
  ratioMin: number;
  ratioMax: number;
  insuranceRate: number;
  overtimeRate: number;
  lateAllowance: number;
  holidayAllowance: number;
  lateThreshold: string;
  slots: SlotDef[];
  need: NeedMap;
};

type ShiftMap = Record<string, string[][]>; // shifts["2026-12-03"][時間帯] = スタッフID[]

type AppData = {
  month: string; // YYYY-MM
  staff: Staff[];
  shifts: ShiftMap;
  flags: Record<string, DateFlag>;
  settings: Settings;
};

type Stat = {
  hours: number;
  days: number;
  slots: number;
  restDays: number;
  restSlots: number;
  lateSlots: number;
  byDow: number[];
  base: number;
  overtime: number;
  allowance: number;
  commute: number;
  insurance: number;
  total: number;
  maxStreak: number;
  overWeeks: string[];
  offAvail: number;
};

type Gap = { date: Date; slot: number; role: Role; need: number; have: number };

type Warning = { level: "warn" | "info"; text: string };

/* =========================================================
   共通関数
========================================================= */

const pad = (n: number) => String(n).padStart(2, "0");

function ymd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseYmd(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

// 月曜=0 ... 日曜=6
function dowOf(d: Date) {
  return (d.getDay() + 6) % 7;
}

function weekKey(d: Date) {
  return ymd(addDays(d, -dowOf(d)));
}

function monthDates(month: string): Date[] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return Array.from({ length: last }, (_, i) => new Date(y, m - 1, i + 1));
}

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

function toMin(t: string) {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function slotHours(s: SlotDef) {
  return Math.max(0, (toMin(s.end) - toMin(s.start)) / 60);
}

function isLate(s: SlotDef, threshold: string) {
  return toMin(s.end) >= toMin(threshold);
}

function yen(v: number) {
  return `¥${Math.round(v).toLocaleString("ja-JP")}`;
}

function pct(v: number) {
  return `${(v * 100).toFixed(1)}%`;
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function isRest(date: Date, flags: Record<string, DateFlag>) {
  return dowOf(date) >= 5 || flags[ymd(date)] === "holiday";
}

function makeAvail(fn: (d: number, s: number) => boolean): boolean[][] {
  return Array.from({ length: 7 }, (_, d) => Array.from({ length: SLOT_COUNT }, (_, s) => fn(d, s)));
}

function makeNum(fn: (d: number, s: number) => number): number[][] {
  return Array.from({ length: 7 }, (_, d) => Array.from({ length: SLOT_COUNT }, (_, s) => fn(d, s)));
}

function emptyRoleCount(): Record<Role, number> {
  return { 医師: 0, 看護師: 0, カウンセラー: 0, 管理栄養士: 0, 医療事務: 0 };
}

function requiredFor(
  settings: Settings,
  flags: Record<string, DateFlag>,
  date: Date,
  role: Role,
  slot: number
) {
  if (flags[ymd(date)] === "closed") return 0;
  return settings.need[role][dowOf(date)]?.[slot] ?? 0;
}

function emptyStat(): Stat {
  return {
    hours: 0,
    days: 0,
    slots: 0,
    restDays: 0,
    restSlots: 0,
    lateSlots: 0,
    byDow: [0, 0, 0, 0, 0, 0, 0],
    base: 0,
    overtime: 0,
    allowance: 0,
    commute: 0,
    insurance: 0,
    total: 0,
    maxStreak: 0,
    overWeeks: [],
    offAvail: 0,
  };
}

/* =========================================================
   初期データ・保存データの整形
========================================================= */

function defaultNeed(): NeedMap {
  // 日曜休診／木曜は午前のみ／カウンセリングは月・水・金
  const open = (d: number, s: number) => {
    if (d === 6) return false;
    if (s === 0) return true;
    if (s === 1) return d <= 4 && d !== 3;
    return d === 0 || d === 2 || d === 4;
  };
  const need = {} as NeedMap;
  for (const role of ROLES) {
    need[role] = makeNum((d, s) => {
      if (!open(d, s)) return 0;
      if (role === "医師" || role === "看護師" || role === "医療事務") return s < 2 ? 1 : 0;
      if (role === "カウンセラー") return s === 2 ? 1 : 0;
      return d === 2 && s === 1 ? 1 : 0; // 管理栄養士：水曜午後
    });
  }
  return need;
}

function defaultSettings(): Settings {
  return {
    salesTarget: 4000000,
    ratioMin: 20,
    ratioMax: 25,
    insuranceRate: 15,
    overtimeRate: 25,
    lateAllowance: 0,
    holidayAllowance: 0,
    lateThreshold: "19:00",
    slots: [
      { id: "am", name: "午前診", start: "09:00", end: "13:00" },
      { id: "pm", name: "午後診", start: "14:30", end: "18:30" },
      { id: "cs", name: "自費カウンセリング", start: "18:30", end: "20:30" },
    ],
    need: defaultNeed(),
  };
}

function sampleStaff(): Staff[] {
  const weekdayAmPm = (d: number, s: number) => d <= 4 && s < 2;
  const base = {
    contractedHours: 160,
    commute: 0,
    insured: false,
    countInLabor: true,
    excludeFairness: false,
    monthlyPay: 0,
    hourlyWage: 0,
  };
  return [
    {
      ...base,
      id: "sample-1",
      name: "院長",
      role: "医師",
      employment: "常勤",
      countInLabor: false,
      excludeFairness: true,
      availability: makeAvail((d, s) => weekdayAmPm(d, s) || (d === 5 && s === 0)),
    },
    {
      ...base,
      id: "sample-2",
      name: "非常勤医師A",
      role: "医師",
      employment: "パート",
      hourlyWage: 8000,
      commute: 1000,
      availability: makeAvail((d, s) => (d === 5 && s === 0) || (d === 1 && s === 1) || (d === 3 && s === 0)),
    },
    {
      ...base,
      id: "sample-3",
      name: "看護師A",
      role: "看護師",
      employment: "常勤",
      monthlyPay: 330000,
      commute: 600,
      insured: true,
      availability: makeAvail((d, s) => weekdayAmPm(d, s) || (d === 5 && s === 0)),
    },
    {
      ...base,
      id: "sample-4",
      name: "看護師B",
      role: "看護師",
      employment: "パート",
      hourlyWage: 1800,
      commute: 600,
      availability: makeAvail((d, s) => ((d === 0 || d === 2 || d === 4) && s < 2) || (d === 5 && s === 0)),
    },
    {
      ...base,
      id: "sample-5",
      name: "カウンセラーA",
      role: "カウンセラー",
      employment: "パート",
      hourlyWage: 2500,
      commute: 700,
      availability: makeAvail((d, s) => s === 2 && (d === 0 || d === 2 || d === 4)),
    },
    {
      ...base,
      id: "sample-6",
      name: "管理栄養士A",
      role: "管理栄養士",
      employment: "パート",
      hourlyWage: 2200,
      commute: 500,
      availability: makeAvail((d, s) => d === 2 && s === 1),
    },
    {
      ...base,
      id: "sample-7",
      name: "医療事務A",
      role: "医療事務",
      employment: "常勤",
      monthlyPay: 250000,
      commute: 500,
      insured: true,
      availability: makeAvail((d, s) => weekdayAmPm(d, s) || (d === 5 && s === 0)),
    },
    {
      ...base,
      id: "sample-8",
      name: "医療事務B",
      role: "医療事務",
      employment: "パート",
      hourlyWage: 1250,
      commute: 400,
      availability: makeAvail((d, s) => (d === 0 || d === 2 || d === 4) && s < 2),
    },
  ];
}

function createDefaultData(): AppData {
  return {
    month: currentMonth(),
    staff: sampleStaff(),
    shifts: {},
    flags: {},
    settings: defaultSettings(),
  };
}

function normalizeStaff(raw: unknown): Staff | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<Staff>;
  const role: Role = ROLES.find((r) => r === s.role) ?? "医療事務";
  return {
    id: s.id ? String(s.id) : newId(),
    name: s.name ?? "名称未設定",
    role,
    employment: s.employment === "常勤" ? "常勤" : "パート",
    monthlyPay: Number(s.monthlyPay) || 0,
    hourlyWage: Number(s.hourlyWage) || 0,
    contractedHours: Number(s.contractedHours) || 160,
    commute: Number(s.commute) || 0,
    insured: Boolean(s.insured),
    countInLabor: s.countInLabor !== false,
    excludeFairness: Boolean(s.excludeFairness),
    availability: makeAvail((d, sl) => Boolean(s.availability?.[d]?.[sl])),
  };
}

function normalizeData(raw: unknown): AppData {
  const base = createDefaultData();
  if (!raw || typeof raw !== "object") return base;
  const d = raw as Partial<AppData>;

  const settings: Settings = { ...base.settings, ...(d.settings ?? {}) };
  settings.slots = base.settings.slots.map((def, i) => ({ ...def, ...(d.settings?.slots?.[i] ?? {}) }));
  const need = defaultNeed();
  for (const role of ROLES) {
    const src = d.settings?.need?.[role];
    if (Array.isArray(src)) {
      need[role] = makeNum((day, s) => Math.max(0, Number(src[day]?.[s]) || 0));
    }
  }
  settings.need = need;

  const staff = Array.isArray(d.staff)
    ? d.staff.map(normalizeStaff).filter((s): s is Staff => s !== null)
    : base.staff;

  const shifts: ShiftMap = {};
  if (d.shifts && typeof d.shifts === "object") {
    for (const [key, row] of Object.entries(d.shifts)) {
      if (!Array.isArray(row)) continue;
      shifts[key] = Array.from({ length: SLOT_COUNT }, (_, i) =>
        Array.isArray(row[i]) ? row[i].map(String) : []
      );
    }
  }

  const flags: Record<string, DateFlag> = {};
  if (d.flags && typeof d.flags === "object") {
    for (const [key, value] of Object.entries(d.flags)) {
      if (value === "closed" || value === "holiday") flags[key] = value;
    }
  }

  return {
    month: typeof d.month === "string" && /^\d{4}-\d{2}$/.test(d.month) ? d.month : base.month,
    staff,
    shifts,
    flags,
    settings,
  };
}

/* =========================================================
   計算ロジック
========================================================= */

function analyze(data: AppData) {
  const { settings, staff, shifts, flags, month } = data;
  const dates = monthDates(month);
  const slotH = settings.slots.map(slotHours);
  const slotLate = settings.slots.map((s) => isLate(s, settings.lateThreshold));
  const byId = new Map(staff.map((s) => [s.id, s] as const));

  const stats: Record<string, Stat> = {};
  const worked: Record<string, Set<string>> = {};
  const weekHours: Record<string, Record<string, number>> = {};
  for (const s of staff) {
    stats[s.id] = emptyStat();
    worked[s.id] = new Set();
    weekHours[s.id] = {};
  }

  const gaps: Gap[] = [];
  const dayStatus: Record<string, number[]> = {};
  const dayShort: Record<string, number> = {};
  let needTotal = 0;
  let filledTotal = 0;
  let shortTotal = 0;
  let overTotal = 0;

  for (const date of dates) {
    const key = ymd(date);
    const dow = dowOf(date);
    const rest = isRest(date, flags);
    const wk = weekKey(date);
    const row = shifts[key] ?? [];
    const statusRow: number[] = [];
    let dShort = 0;

    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const have = emptyRoleCount();
      for (const id of row[slot] ?? []) {
        const st = byId.get(id);
        if (!st) continue;
        have[st.role] += 1;
        const stat = stats[id];
        stat.hours += slotH[slot];
        stat.slots += 1;
        if (!worked[id].has(key)) {
          worked[id].add(key);
          stat.days += 1;
          stat.byDow[dow] += 1;
          if (rest) stat.restDays += 1;
        }
        if (rest) stat.restSlots += 1;
        if (slotLate[slot]) stat.lateSlots += 1;
        weekHours[id][wk] = (weekHours[id][wk] ?? 0) + slotH[slot];
        if (!st.availability[dow]?.[slot]) stat.offAvail += 1;
      }

      let anyNeed = false;
      let short = false;
      let over = false;
      for (const role of ROLES) {
        const need = requiredFor(settings, flags, date, role, slot);
        const h = have[role];
        if (need > 0) anyNeed = true;
        needTotal += need;
        filledTotal += Math.min(need, h);
        if (h < need) {
          shortTotal += need - h;
          dShort += need - h;
          short = true;
          gaps.push({ date, slot, role, need, have: h });
        }
        if (h > need) {
          overTotal += h - need;
          over = true;
        }
      }
      statusRow.push(short ? 2 : over ? 3 : anyNeed ? 1 : 0);
    }
    dayStatus[key] = statusRow;
    dayShort[key] = dShort;
  }

  const warnings: Warning[] = [];
  const totals = { labor: 0, base: 0, overtime: 0, allowance: 0, commute: 0, insurance: 0 };
  const byRole = emptyRoleCount();
  const byEmployment: Record<Employment, number> = { 常勤: 0, パート: 0 };
  const insuranceRate = settings.insuranceRate / 100;

  for (const s of staff) {
    const st = stats[s.id];

    let streak = 0;
    for (const date of dates) {
      if (worked[s.id].has(ymd(date))) {
        streak += 1;
        st.maxStreak = Math.max(st.maxStreak, streak);
      } else {
        streak = 0;
      }
    }
    for (const [wk, h] of Object.entries(weekHours[s.id])) {
      if (h > 40) {
        const wd = parseYmd(wk);
        st.overWeeks.push(`${wd.getMonth() + 1}/${wd.getDate()}の週（${h}時間）`);
      }
    }

    if (s.employment === "常勤") {
      st.base = s.monthlyPay;
      const eq = s.contractedHours > 0 ? s.monthlyPay / s.contractedHours : 0;
      st.overtime =
        Math.max(0, st.hours - s.contractedHours) * eq * (1 + settings.overtimeRate / 100);
    } else {
      st.base = s.hourlyWage * st.hours;
      st.overtime = 0;
    }
    st.allowance = st.lateSlots * settings.lateAllowance + st.restSlots * settings.holidayAllowance;
    st.commute = s.commute * st.days;
    const gross = st.base + st.overtime + st.allowance + st.commute;
    st.insurance = s.insured ? gross * insuranceRate : 0;
    st.total = gross + st.insurance;

    if (s.countInLabor) {
      totals.labor += st.total;
      totals.base += st.base;
      totals.overtime += st.overtime;
      totals.allowance += st.allowance;
      totals.commute += st.commute;
      totals.insurance += st.insurance;
      byRole[s.role] += st.total;
      byEmployment[s.employment] += st.total;
    }

    if (st.overWeeks.length > 0) {
      warnings.push({ level: "warn", text: `${s.name}：週40時間を超える週があります（${st.overWeeks.join("、")}）` });
    }
    if (st.maxStreak >= 6) {
      warnings.push({ level: "warn", text: `${s.name}：${st.maxStreak}連勤になっています` });
    }
    if (st.offAvail > 0) {
      warnings.push({
        level: "warn",
        text: `${s.name}：勤務可能設定外のコマに${st.offAvail}回入っています`,
      });
    }
    if (s.employment === "常勤" && st.hours > s.contractedHours) {
      warnings.push({
        level: "warn",
        text: `${s.name}：所定時間を${(st.hours - s.contractedHours).toFixed(1)}時間超過（残業代 ${yen(st.overtime)}）`,
      });
    }
    if (s.employment === "常勤" && s.countInLabor && s.contractedHours > 0 && st.hours < s.contractedHours * 0.6) {
      warnings.push({
        level: "info",
        text: `${s.name}：所定時間の${Math.round((st.hours / s.contractedHours) * 100)}%しか稼働しておらず、固定費に余力があります`,
      });
    }
  }

  return {
    dates,
    stats,
    gaps,
    dayStatus,
    dayShort,
    needTotal,
    filledTotal,
    shortTotal,
    overTotal,
    totals,
    byRole,
    byEmployment,
    warnings,
    slotH,
    slotLate,
  };
}

type Analysis = ReturnType<typeof analyze>;

// 不足している枠を、公平性またはコストを優先して自動で埋める
function autoFill(data: AppData, mode: FillMode, reset: boolean) {
  const { settings, staff, flags, month } = data;
  const dates = monthDates(month);
  const slotH = settings.slots.map(slotHours);
  const slotLate = settings.slots.map((s) => isLate(s, settings.lateThreshold));
  const shifts: ShiftMap = { ...data.shifts };
  if (reset) for (const d of dates) delete shifts[ymd(d)];

  type Info = {
    hours: number;
    rest: Set<string>;
    late: number;
    days: Set<string>;
    week: Record<string, number>;
  };
  const info: Record<string, Info> = {};
  for (const s of staff) {
    info[s.id] = { hours: 0, rest: new Set(), late: 0, days: new Set(), week: {} };
  }

  const record = (id: string, date: Date, slot: number) => {
    const i = info[id];
    if (!i) return;
    const key = ymd(date);
    const wk = weekKey(date);
    i.hours += slotH[slot];
    i.days.add(key);
    i.week[wk] = (i.week[wk] ?? 0) + slotH[slot];
    if (isRest(date, flags)) i.rest.add(key);
    if (slotLate[slot]) i.late += 1;
  };

  for (const d of dates) {
    const row = shifts[ymd(d)];
    if (!row) continue;
    row.forEach((ids, slot) => ids.forEach((id) => record(id, d, slot)));
  }

  // これ以上働かせたときの1時間あたりの追加コスト（常勤は所定時間内なら0）
  const marginal = (s: Staff) => {
    if (s.employment === "パート") return s.hourlyWage;
    const eq = s.contractedHours > 0 ? s.monthlyPay / s.contractedHours : 0;
    return info[s.id].hours < s.contractedHours ? 0 : eq * (1 + settings.overtimeRate / 100);
  };
  const load = (s: Staff) =>
    info[s.id].hours / (s.employment === "常勤" ? Math.max(1, s.contractedHours) : 100);

  let filled = 0;
  let unfilled = 0;

  for (const date of dates) {
    const key = ymd(date);
    const dow = dowOf(date);
    const rest = isRest(date, flags);
    const wk = weekKey(date);
    const row: string[][] = Array.from({ length: SLOT_COUNT }, (_, i) => [...(shifts[key]?.[i] ?? [])]);

    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      for (const role of ROLES) {
        const need = requiredFor(settings, flags, date, role, slot);
        let have = row[slot].filter((id) => staff.find((s) => s.id === id)?.role === role).length;

        while (have < need) {
          const candidates = staff.filter((s) => {
            if (s.role !== role || !s.availability[dow]?.[slot] || row[slot].includes(s.id)) return false;
            const i = info[s.id];
            if ((i.week[wk] ?? 0) + slotH[slot] > 40) return false; // 週40時間まで
            if (!i.days.has(key)) {
              let streak = 0;
              for (let k = 1; k <= 6; k++) {
                if (i.days.has(ymd(addDays(date, -k)))) streak += 1;
                else break;
              }
              if (streak >= 6) return false; // 7連勤を防ぐ
            }
            return true;
          });

          if (candidates.length === 0) {
            unfilled += need - have;
            break;
          }

          const metric = (s: Staff) => (slotLate[slot] ? info[s.id].late : rest ? info[s.id].rest.size : 0);
          candidates.sort((a, b) =>
            mode === "fair"
              ? metric(a) - metric(b) || load(a) - load(b) || marginal(a) - marginal(b)
              : marginal(a) - marginal(b) || metric(a) - metric(b) || load(a) - load(b)
          );

          const pick = candidates[0];
          row[slot].push(pick.id);
          record(pick.id, date, slot);
          filled += 1;
          have += 1;
        }
      }
    }

    if (row.some((r) => r.length > 0)) shifts[key] = row;
    else delete shifts[key];
  }

  return { shifts, filled, unfilled };
}

function metricStats(values: number[]) {
  if (values.length === 0) return { mean: 0, min: 0, max: 0, score: null as number | null };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (mean === 0) return { mean, min, max, score: null as number | null };
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length;
  const cv = Math.sqrt(variance) / mean;
  return { mean, min, max, score: Math.round(Math.max(0, 100 - cv * 100)) as number | null };
}

function scoreTone(score: number | null) {
  if (score === null) return { text: "text-slate-400", label: "データなし" };
  if (score >= 80) return { text: "text-emerald-600", label: "良好" };
  if (score >= 60) return { text: "text-amber-600", label: "やや偏りあり" };
  return { text: "text-red-600", label: "偏りが大きい" };
}

/* =========================================================
   共通UI部品
========================================================= */

const FIELD = "w-full rounded-xl bg-slate-100 p-3 text-base";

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

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full px-4 py-2 text-sm font-bold ${
        active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"
      }`}
    >
      {children}
    </button>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
      {children}
    </p>
  );
}

function Sheet({
  title,
  onClose,
  closeOnBackdrop = true,
  children,
}: {
  title: string;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60"
      onClick={() => closeOnBackdrop && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-lg font-black">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="h-9 w-9 rounded-full bg-slate-100 text-lg font-black"
          >
            ×
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-8 pt-4">{children}</div>
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  suffix,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
  step?: number;
}) {
  return (
    <label className="block text-sm font-bold">
      {label}
      <div className="mt-2 flex items-center gap-2">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step={step}
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className={`${FIELD} font-normal`}
        />
        {suffix && <span className="shrink-0 text-sm font-normal text-slate-500">{suffix}</span>}
      </div>
    </label>
  );
}

function RatioGauge({ ratio, min, max }: { ratio: number; min: number; max: number }) {
  const scale = Math.max(0.4, max * 1.6, ratio * 1.15);
  return (
    <div>
      <div className="relative h-5 overflow-hidden rounded-full bg-slate-200">
        <div
          className="absolute inset-y-0 bg-emerald-200"
          style={{ left: `${(min / scale) * 100}%`, width: `${((max - min) / scale) * 100}%` }}
        />
        <div
          className="absolute inset-y-0 w-1.5 -translate-x-1/2 bg-slate-900"
          style={{ left: `${Math.min(100, (ratio / scale) * 100)}%` }}
        />
      </div>
      <div className="relative mt-1 h-4 text-[10px] font-bold text-slate-500">
        <span className="absolute -translate-x-1/2" style={{ left: `${(min / scale) * 100}%` }}>
          {Math.round(min * 100)}%
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${(max / scale) * 100}%` }}>
          {Math.round(max * 100)}%
        </span>
      </div>
    </div>
  );
}

/* =========================================================
   日別シフト編集シート
========================================================= */

function DateSheet({
  dateKey,
  data,
  onToggle,
  onFlag,
  onClose,
}: {
  dateKey: string;
  data: AppData;
  onToggle: (key: string, slot: number, id: string) => void;
  onFlag: (key: string, flag: DateFlag | null) => void;
  onClose: () => void;
}) {
  const date = parseYmd(dateKey);
  const dow = dowOf(date);
  const { settings, staff, shifts, flags } = data;
  const flag = flags[dateKey];
  const row = shifts[dateKey] ?? [];
  const sorted = [...staff].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));

  return (
    <Sheet title={`${date.getMonth() + 1}/${date.getDate()}（${DOW_LABELS[dow]}）のシフト`} onClose={onClose}>
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <Chip active={flag === "closed"} onClick={() => onFlag(dateKey, flag === "closed" ? null : "closed")}>
            休診日にする
          </Chip>
          <Chip active={flag === "holiday"} onClick={() => onFlag(dateKey, flag === "holiday" ? null : "holiday")}>
            祝日（休日扱い）
          </Chip>
        </div>

        {settings.slots.map((slot, si) => {
          const ids = row[si] ?? [];
          const late = isLate(slot, settings.lateThreshold);
          const have = emptyRoleCount();
          for (const id of ids) {
            const st = staff.find((s) => s.id === id);
            if (st) have[st.role] += 1;
          }
          return (
            <div key={slot.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-black">{slot.name}</p>
                <span className="text-xs text-slate-500">
                  {slot.start}〜{slot.end}（{slotHours(slot)}時間）
                </span>
                {late && <Badge className="bg-indigo-100 text-indigo-800">遅番</Badge>}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ROLES.map((role) => {
                  const need = requiredFor(settings, flags, date, role, si);
                  const h = have[role];
                  if (need === 0 && h === 0) return null;
                  const tone =
                    h === need
                      ? "bg-emerald-100 text-emerald-800"
                      : h < need
                        ? "bg-red-100 text-red-700"
                        : "bg-amber-100 text-amber-800";
                  return (
                    <span key={role} className={`rounded-full px-2.5 py-1 text-xs font-bold ${tone}`}>
                      {role} {h}/{need}
                    </span>
                  );
                })}
              </div>

              {sorted.length === 0 ? (
                <p className="text-sm text-slate-500">スタッフが登録されていません。</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {sorted.map((s) => {
                    const on = ids.includes(s.id);
                    const available = s.availability[dow]?.[si];
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={on}
                        title={available ? undefined : "勤務可能設定外"}
                        onClick={() => onToggle(dateKey, si, s.id)}
                        className={`rounded-xl px-3 py-2 text-left text-sm font-bold ${
                          on
                            ? "bg-emerald-600 text-white"
                            : available
                              ? "bg-slate-100 text-slate-800"
                              : "border border-dashed border-slate-300 bg-white text-slate-400"
                        }`}
                      >
                        {available ? "" : "△ "}
                        {s.name}
                        <span className="block text-[10px] font-normal opacity-70">
                          {s.role}・{s.employment}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        <p className="text-xs text-slate-500">△ は「勤務可能」に入っていない枠です。入れることはできますが警告が出ます。</p>
      </div>
    </Sheet>
  );
}

/* =========================================================
   スタッフ登録・編集フォーム
========================================================= */

function StaffForm({
  initial,
  slots,
  onSave,
}: {
  initial?: Staff;
  slots: SlotDef[];
  onSave: (staff: Staff) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [role, setRole] = useState<Role>(initial?.role ?? "看護師");
  const [employment, setEmployment] = useState<Employment>(initial?.employment ?? "パート");
  const [monthlyPay, setMonthlyPay] = useState(String(initial?.monthlyPay ?? 300000));
  const [hourlyWage, setHourlyWage] = useState(String(initial?.hourlyWage ?? 1500));
  const [contractedHours, setContractedHours] = useState(String(initial?.contractedHours ?? 160));
  const [commute, setCommute] = useState(String(initial?.commute ?? 0));
  const [insured, setInsured] = useState(initial?.insured ?? false);
  const [countInLabor, setCountInLabor] = useState(initial?.countInLabor ?? true);
  const [excludeFairness, setExcludeFairness] = useState(initial?.excludeFairness ?? false);
  const [avail, setAvail] = useState<boolean[][]>(
    initial?.availability ?? makeAvail((d, s) => d <= 4 && s < 2)
  );

  const num = (v: string) => Math.max(0, Number(v) || 0);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: initial?.id ?? newId(),
      name: name.trim(),
      role,
      employment,
      monthlyPay: num(monthlyPay),
      hourlyWage: num(hourlyWage),
      contractedHours: num(contractedHours) || 160,
      commute: num(commute),
      insured,
      countInLabor,
      excludeFairness,
      availability: avail,
    });
  };

  const toggleAvail = (d: number, s: number) =>
    setAvail((prev) => prev.map((row, di) => row.map((v, si) => (di === d && si === s ? !v : v))));

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <label className="block text-sm font-bold">
        名前
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="例：看護師C"
          className={`mt-2 font-normal ${FIELD}`}
        />
      </label>

      <div>
        <p className="mb-2 text-sm font-bold">職種</p>
        <div className="flex flex-wrap gap-2">
          {ROLES.map((r) => (
            <Chip key={r} active={role === r} onClick={() => setRole(r)}>
              {r}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-bold">雇用形態</p>
        <div className="flex gap-2">
          <Chip active={employment === "常勤"} onClick={() => setEmployment("常勤")}>
            常勤（月給）
          </Chip>
          <Chip active={employment === "パート"} onClick={() => setEmployment("パート")}>
            パート（時給）
          </Chip>
        </div>
      </div>

      {employment === "常勤" ? (
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-bold">
            月給（円）
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={monthlyPay}
              onChange={(e) => setMonthlyPay(e.target.value)}
              className={`mt-2 font-normal ${FIELD}`}
            />
          </label>
          <label className="block text-sm font-bold">
            月の所定時間
            <input
              type="number"
              inputMode="numeric"
              min="1"
              value={contractedHours}
              onChange={(e) => setContractedHours(e.target.value)}
              className={`mt-2 font-normal ${FIELD}`}
            />
          </label>
        </div>
      ) : (
        <label className="block text-sm font-bold">
          時給（円）
          <input
            type="number"
            inputMode="numeric"
            min="0"
            value={hourlyWage}
            onChange={(e) => setHourlyWage(e.target.value)}
            className={`mt-2 font-normal ${FIELD}`}
          />
        </label>
      )}

      <label className="block text-sm font-bold">
        交通費（1出勤日あたり・円）
        <input
          type="number"
          inputMode="numeric"
          min="0"
          value={commute}
          onChange={(e) => setCommute(e.target.value)}
          className={`mt-2 font-normal ${FIELD}`}
        />
      </label>

      <div className="space-y-2">
        {[
          { label: "社会保険・労働保険の事業主負担を計上する", value: insured, set: setInsured },
          { label: "人件費率の計算に含める（院長・役員報酬は外す）", value: countInLabor, set: setCountInLabor },
          { label: "公平性の集計から除外する", value: excludeFairness, set: setExcludeFairness },
        ].map((item) => (
          <label key={item.label} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-emerald-600"
              checked={item.value}
              onChange={(e) => item.set(e.target.checked)}
            />
            {item.label}
          </label>
        ))}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-bold">勤務可能な枠（自動作成で使います）</p>
          <div className="flex gap-2 text-xs font-bold">
            <button
              type="button"
              onClick={() => setAvail(makeAvail((d, s) => d <= 4 && s < 2))}
              className="rounded-full bg-slate-100 px-3 py-1.5"
            >
              平日の診療
            </button>
            <button
              type="button"
              onClick={() => setAvail(makeAvail(() => false))}
              className="rounded-full bg-slate-100 px-3 py-1.5"
            >
              クリア
            </button>
          </div>
        </div>
        <div className="grid grid-cols-[2rem_repeat(3,1fr)] gap-1.5 text-center">
          <span />
          {slots.map((s) => (
            <span key={s.id} className="truncate text-[11px] font-bold text-slate-500">
              {s.name}
            </span>
          ))}
          {DOW_LABELS.map((label, d) => (
            <Fragment key={label}>
              <span className="flex items-center justify-center text-xs font-bold text-slate-500">{label}</span>
              {slots.map((s, si) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={avail[d][si]}
                  onClick={() => toggleAvail(d, si)}
                  className={`h-10 rounded-lg text-sm font-black ${
                    avail[d][si] ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-300"
                  }`}
                >
                  {avail[d][si] ? "✓" : "–"}
                </button>
              ))}
            </Fragment>
          ))}
        </div>
      </div>

      <button type="submit" className="w-full rounded-full bg-emerald-600 p-4 font-black text-white">
        {initial ? "変更を保存する" : "スタッフを追加する"}
      </button>
    </form>
  );
}

/* =========================================================
   メイン画面
========================================================= */

export default function ShiftSimulatorPage() {
  const [data, setData] = useState<AppData>(createDefaultData);
  const [isLoaded, setIsLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>("summary");
  const [dateSheet, setDateSheet] = useState<string | null>(null);
  const [staffForm, setStaffForm] = useState<{ id: string | null } | null>(null);
  const [fillMode, setFillMode] = useState<FillMode>("fair");
  const [fairRole, setFairRole] = useState<Role | "all">("all");
  const [fairEmp, setFairEmp] = useState<Employment | "all">("all");
  const [needRole, setNeedRole] = useState<Role>("医師");
  const [toast, setToast] = useState("");

  /* ---------- 保存データの読み込み・保存 ---------- */
  useEffect(() => {
    let next: AppData | null = null;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) next = normalizeData(JSON.parse(saved));
    } catch (error) {
      console.error("保存データの読み込みに失敗しました", error);
    }
    if (!next) {
      // 初回はサンプルのシフトを自動作成して、画面がすぐ確認できるようにする
      const base = createDefaultData();
      next = { ...base, shifts: autoFill(base, "fair", true).shifts };
    }
    setData(next);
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
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const analysis: Analysis = useMemo(() => analyze(data), [data]);

  if (!isLoaded) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-950 font-black text-white">
        読み込み中...
      </main>
    );
  }

  const { settings, staff, shifts, flags, month } = data;
  const { stats, totals } = analysis;

  /* ---------- 更新処理 ---------- */
  const updateSettings = (patch: Partial<Settings>) =>
    setData((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));

  const updateSlot = (index: number, patch: Partial<SlotDef>) =>
    setData((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        slots: prev.settings.slots.map((s, i) => (i === index ? { ...s, ...patch } : s)),
      },
    }));

  const setNeed = (role: Role, dow: number, slot: number, delta: number) =>
    setData((prev) => {
      const grid = prev.settings.need[role].map((r) => [...r]);
      grid[dow][slot] = Math.min(9, Math.max(0, grid[dow][slot] + delta));
      return {
        ...prev,
        settings: { ...prev.settings, need: { ...prev.settings.need, [role]: grid } },
      };
    });

  const toggleAssign = (key: string, slot: number, id: string) =>
    setData((prev) => {
      const row = Array.from({ length: SLOT_COUNT }, (_, i) => [...(prev.shifts[key]?.[i] ?? [])]);
      row[slot] = row[slot].includes(id) ? row[slot].filter((x) => x !== id) : [...row[slot], id];
      return { ...prev, shifts: { ...prev.shifts, [key]: row } };
    });

  const setFlag = (key: string, flag: DateFlag | null) =>
    setData((prev) => {
      const next = { ...prev.flags };
      if (flag) next[key] = flag;
      else delete next[key];
      return { ...prev, flags: next };
    });

  const runFill = (reset: boolean) => {
    if (reset && !window.confirm("この月のシフトをすべて消して、自動で作り直しますか？")) return;
    const result = autoFill(data, fillMode, reset);
    setData((prev) => ({ ...prev, shifts: result.shifts }));
    setToast(
      result.unfilled > 0
        ? `${result.filled}枠を補充しました。勤務可能なスタッフがおらず${result.unfilled}枠は埋まりませんでした。`
        : `${result.filled}枠を補充しました。`
    );
  };

  const clearMonth = () => {
    if (!window.confirm("この月のシフトをすべて消しますか？")) return;
    setData((prev) => {
      const next = { ...prev.shifts };
      for (const d of monthDates(prev.month)) delete next[ymd(d)];
      return { ...prev, shifts: next };
    });
  };

  const saveStaff = (member: Staff) => {
    setData((prev) => {
      const exists = prev.staff.some((s) => s.id === member.id);
      return {
        ...prev,
        staff: exists ? prev.staff.map((s) => (s.id === member.id ? member : s)) : [...prev.staff, member],
      };
    });
    setStaffForm(null);
    setToast(staffForm?.id ? "変更を保存しました。" : "スタッフを追加しました。");
  };

  const removeStaff = (member: Staff) => {
    if (!window.confirm(`「${member.name}」を削除しますか？\nこのスタッフのシフトも消えます。`)) return;
    setData((prev) => {
      const nextShifts: ShiftMap = {};
      for (const [key, row] of Object.entries(prev.shifts)) {
        nextShifts[key] = row.map((ids) => ids.filter((id) => id !== member.id));
      }
      return { ...prev, staff: prev.staff.filter((s) => s.id !== member.id), shifts: nextShifts };
    });
  };

  const resetSample = () => {
    if (!window.confirm("すべてのデータをサンプルに戻しますか？")) return;
    const base = createDefaultData();
    setData({ ...base, shifts: autoFill(base, "fair", true).shifts });
    setToast("サンプルデータに戻しました。");
  };

  const resetEmpty = () => {
    if (!window.confirm("スタッフとシフトをすべて削除して、空の状態から始めますか？")) return;
    setData((prev) => ({ ...prev, staff: [], shifts: {}, flags: {} }));
  };

  /* ---------- CSV出力 ---------- */
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

  const download = (name: string, text: string) => {
    const blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportStaffCsv = () => {
    const header = [
      "氏名", "職種", "雇用形態", "労働時間", "出勤日数", "土日祝日数", "遅番回数",
      "基本給・時給分", "残業代", "手当", "交通費", "法定福利費", "人件費合計", "人件費率に含む",
    ];
    const rows = staff.map((s) => {
      const st = stats[s.id];
      return [
        s.name, s.role, s.employment, st.hours, st.days, st.restDays, st.lateSlots,
        Math.round(st.base), Math.round(st.overtime), Math.round(st.allowance),
        Math.round(st.commute), Math.round(st.insurance), Math.round(st.total),
        s.countInLabor ? "はい" : "いいえ",
      ];
    });
    download(
      `staff-labor-${month}.csv`,
      [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n")
    );
  };

  const exportShiftCsv = () => {
    const rows: (string | number)[][] = [["日付", "曜日", "時間帯", "スタッフ"]];
    for (const date of analysis.dates) {
      const row = shifts[ymd(date)] ?? [];
      settings.slots.forEach((slot, si) => {
        const names = (row[si] ?? [])
          .map((id) => staff.find((s) => s.id === id)?.name)
          .filter((n): n is string => Boolean(n))
          .join(" / ");
        if (names) rows.push([ymd(date), DOW_LABELS[dowOf(date)], slot.name, names]);
      });
    }
    download(`shift-${month}.csv`, rows.map((r) => r.map(esc).join(",")).join("\r\n"));
  };

  /* ---------- 表示用の値 ---------- */
  const [yy, mm] = month.split("-").map(Number);
  const ratio = settings.salesTarget > 0 ? totals.labor / settings.salesTarget : 0;
  const rMin = settings.ratioMin / 100;
  const rMax = settings.ratioMax / 100;
  const hasSales = settings.salesTarget > 0;

  const verdict = !hasSales
    ? { label: "未設定", tone: "text-slate-500", badge: "bg-slate-100 text-slate-600", message: "「設定」タブで月間売上目標を入力してください。" }
    : ratio > rMax
      ? {
          label: "超過",
          tone: "text-red-600",
          badge: "bg-red-100 text-red-700",
          message: `適正上限（${settings.ratioMax}%）を ${yen(totals.labor - settings.salesTarget * rMax)} 超えています。シフトの見直しか売上目標の確認を。`,
        }
      : ratio < rMin
        ? {
            label: "低め",
            tone: "text-sky-600",
            badge: "bg-sky-100 text-sky-700",
            message: `適正下限（${settings.ratioMin}%）を下回っています。人手不足や採用余力がないか確認しましょう。`,
          }
        : {
            label: "適正",
            tone: "text-emerald-600",
            badge: "bg-emerald-100 text-emerald-800",
            message: `適正ライン内です。上限まであと ${yen(settings.salesTarget * rMax - totals.labor)} の余裕があります。`,
          };

  const coverage = analysis.needTotal > 0 ? analysis.filledTotal / analysis.needTotal : 1;

  /* ---------- 公平性の集計 ---------- */
  const group = staff.filter(
    (s) =>
      !s.excludeFairness &&
      (fairRole === "all" || s.role === fairRole) &&
      (fairEmp === "all" || s.employment === fairEmp)
  );
  const fairMetrics = [
    { key: "rest", label: "土日祝の出勤日数", unit: "日", get: (s: Staff) => stats[s.id].restDays },
    { key: "late", label: "遅番の回数", unit: "回", get: (s: Staff) => stats[s.id].lateSlots },
    { key: "hours", label: "総労働時間", unit: "時間", get: (s: Staff) => stats[s.id].hours },
  ].map((m) => {
    const values = group.map(m.get);
    return { ...m, values, ...metricStats(values) };
  });
  const scored = fairMetrics.filter((m) => m.key !== "hours" && m.score !== null);
  const overall =
    scored.length > 0
      ? Math.round(scored.reduce((a, m) => a + (m.score ?? 0), 0) / scored.length)
      : null;

  const insights: string[] = [];
  if (group.length >= 2) {
    for (const m of fairMetrics) {
      if (m.max === 0) continue;
      const hi = group.find((s) => m.get(s) === m.max);
      const lo = group.find((s) => m.get(s) === m.min);
      const gap = m.max - m.min;
      const notable = m.key === "hours" ? gap >= Math.max(8, m.mean * 0.5) : gap >= 2;
      if (hi && lo && notable) {
        insights.push(
          `${m.label}：${hi.name}さんが${Number(m.max.toFixed(1))}${m.unit}に対し、${lo.name}さんは${Number(m.min.toFixed(1))}${m.unit}（差 ${Number(gap.toFixed(1))}${m.unit}）`
        );
      }
    }
  }
  const heatMax = Math.max(1, ...group.flatMap((s) => stats[s.id].byDow));

  const needThisMonth = analysis.needTotal;

  const TABS: { key: Tab; label: string }[] = [
    { key: "summary", label: "サマリー" },
    { key: "shift", label: "シフト" },
    { key: "fairness", label: "公平性" },
    { key: "staff", label: "スタッフ" },
    { key: "settings", label: "設定" },
  ];

  const monthNav = (
    <div className="flex items-center justify-between">
      <button
        type="button"
        aria-label="前の月"
        onClick={() => setData((prev) => ({ ...prev, month: shiftMonth(prev.month, -1) }))}
        className="h-10 w-10 rounded-full bg-white text-lg font-black ring-1 ring-black/10"
      >
        ‹
      </button>
      <p className="text-lg font-black">
        {yy}年{mm}月
      </p>
      <button
        type="button"
        aria-label="次の月"
        onClick={() => setData((prev) => ({ ...prev, month: shiftMonth(prev.month, 1) }))}
        className="h-10 w-10 rounded-full bg-white text-lg font-black ring-1 ring-black/10"
      >
        ›
      </button>
    </div>
  );

  const leadBlank = dowOf(analysis.dates[0]);

  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900">
      {/* ---------- ヘッダー ---------- */}
      <header className="sticky top-0 z-20 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold tracking-widest text-slate-400">CLINIC OPENING PROJECT</p>
            <p className="truncate text-sm font-black">シフト公平性＆人件費率シミュレーター</p>
          </div>
          <Link href="/" className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-xs font-bold">
            ← ホーム
          </Link>
        </div>
        <nav className="mx-auto grid max-w-2xl grid-cols-5 border-t border-white/10">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-current={tab === item.key ? "page" : undefined}
              onClick={() => {
                setTab(item.key);
                window.scrollTo({ top: 0 });
              }}
              className={`py-3 text-xs font-black ${
                tab === item.key ? "border-b-2 border-emerald-400 text-white" : "text-slate-400"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-24 pt-4">
        {tab !== "settings" && tab !== "staff" && monthNav}

        {/* ================= サマリー ================= */}
        {tab === "summary" && (
          <>
            <Card>
              <p className="text-xs font-bold text-slate-500">この月の人件費合計</p>
              <p className="mt-1 text-4xl font-black">{yen(totals.labor)}</p>
              <div className="mt-4 flex items-end justify-between">
                <div>
                  <p className="text-xs text-slate-500">売上目標に対する人件費率</p>
                  <p className={`text-3xl font-black ${verdict.tone}`}>{hasSales ? pct(ratio) : "—"}</p>
                </div>
                <Badge className={verdict.badge}>{verdict.label}</Badge>
              </div>
              <div className="mt-3">
                <RatioGauge ratio={ratio} min={rMin} max={rMax} />
              </div>
              <p className="mt-2 text-sm text-slate-600">{verdict.message}</p>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm">
                <div>
                  <p className="text-xs text-slate-500">月間売上目標</p>
                  <p className="font-black">{yen(settings.salesTarget)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">この人件費で適正になる売上</p>
                  <p className="font-black">
                    {totals.labor > 0 && rMax > 0 && rMin > 0
                      ? `${yen(totals.labor / rMax)}〜${yen(totals.labor / rMin)}`
                      : "—"}
                  </p>
                </div>
              </div>
            </Card>

            <Card>
              <p className="font-black">人件費の内訳</p>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {[
                  ["基本給・時給分", totals.base],
                  ["残業代", totals.overtime],
                  ["遅番・休日手当", totals.allowance],
                  ["交通費", totals.commute],
                  ["法定福利費", totals.insurance],
                ].map(([label, value]) => (
                  <Fragment key={label as string}>
                    <span className="text-slate-500">{label}</span>
                    <span className="text-right font-bold">{yen(value as number)}</span>
                  </Fragment>
                ))}
              </div>

              <p className="mt-5 text-xs font-bold text-slate-500">職種別</p>
              <div className="mt-2 space-y-2">
                {ROLES.map((role) => {
                  const value = analysis.byRole[role];
                  if (value === 0) return null;
                  return (
                    <div key={role}>
                      <div className="flex justify-between text-sm">
                        <span className="font-bold">{role}</span>
                        <span>
                          {yen(value)}
                          <span className="ml-2 text-xs text-slate-400">
                            {totals.labor > 0 ? Math.round((value / totals.labor) * 100) : 0}%
                          </span>
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full ${ROLE_BAR[role]}`}
                          style={{ width: `${totals.labor > 0 ? (value / totals.labor) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-4 text-xs text-slate-500">
                常勤 {yen(analysis.byEmployment.常勤)} ／ パート {yen(analysis.byEmployment.パート)}
              </p>
            </Card>

            <Card>
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-500">必要人数の充足率</p>
                  <p
                    className={`text-3xl font-black ${
                      coverage >= 1 ? "text-emerald-600" : coverage >= 0.9 ? "text-amber-600" : "text-red-600"
                    }`}
                  >
                    {Math.round(coverage * 100)}%
                  </p>
                </div>
                <div className="text-right text-xs text-slate-500">
                  <p>不足 {analysis.shortTotal} 枠</p>
                  <p>過剰 {analysis.overTotal} 枠</p>
                </div>
              </div>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.min(100, coverage * 100)}%` }}
                />
              </div>
              {analysis.gaps.length > 0 ? (
                <ul className="mt-4 space-y-1.5 text-sm">
                  {analysis.gaps.slice(0, 8).map((g, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" />
                      <span className="min-w-0 break-words">
                        {g.date.getMonth() + 1}/{g.date.getDate()}（{DOW_LABELS[dowOf(g.date)]}）
                        {settings.slots[g.slot].name}：{g.role} {g.have}/{g.need}
                      </span>
                    </li>
                  ))}
                  {analysis.gaps.length > 8 && (
                    <li className="text-xs text-slate-500">ほか {analysis.gaps.length - 8} 件</li>
                  )}
                </ul>
              ) : (
                <p className="mt-3 text-sm font-bold text-emerald-700">すべての枠で必要人数を満たしています。</p>
              )}
              <button
                type="button"
                onClick={() => setTab("shift")}
                className="mt-4 w-full rounded-full bg-slate-900 p-3 text-sm font-black text-white"
              >
                シフトを編集する
              </button>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <p className="font-black">公平性スコア</p>
                <p className={`text-2xl font-black ${scoreTone(overall).text}`}>{overall ?? "—"}</p>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                土日祝と遅番の偏り（{scoreTone(overall).label}）。詳しくは「公平性」タブで確認できます。
              </p>
            </Card>

            <Card>
              <p className="font-black">チェック項目</p>
              {analysis.warnings.length === 0 ? (
                <p className="mt-2 text-sm font-bold text-emerald-700">気になる点はありません。</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {analysis.warnings.map((w, i) => (
                    <li
                      key={i}
                      className={`rounded-xl p-3 text-sm ${
                        w.level === "warn" ? "bg-orange-50 text-orange-900" : "bg-sky-50 text-sky-900"
                      }`}
                    >
                      {w.text}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <p className="font-black">スタッフ別の人件費</p>
              {staff.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">スタッフが登録されていません。</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {[...staff]
                    .sort((a, b) => stats[b.id].total - stats[a.id].total)
                    .map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-bold">
                            {s.name}
                            {!s.countInLabor && <span className="ml-1 text-xs font-normal text-slate-400">（率に含めない）</span>}
                          </p>
                          <p className="text-xs text-slate-500">
                            {s.role}・{s.employment}・{Number(stats[s.id].hours.toFixed(1))}時間・{stats[s.id].days}日
                          </p>
                        </div>
                        <p className="shrink-0 font-black">{yen(stats[s.id].total)}</p>
                      </div>
                    ))}
                </div>
              )}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={exportStaffCsv} className="rounded-full bg-slate-100 p-3 text-xs font-bold">
                  集計をCSV保存
                </button>
                <button type="button" onClick={exportShiftCsv} className="rounded-full bg-slate-100 p-3 text-xs font-bold">
                  シフト表をCSV保存
                </button>
              </div>
            </Card>
          </>
        )}

        {/* ================= シフト ================= */}
        {tab === "shift" && (
          <>
            <Card className="flex items-center justify-between gap-3 !p-4">
              <div>
                <p className="text-xs text-slate-500">人件費合計</p>
                <p className="text-xl font-black">{yen(totals.labor)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">人件費率</p>
                <p className={`text-xl font-black ${verdict.tone}`}>{hasSales ? pct(ratio) : "—"}</p>
              </div>
              <Badge className={verdict.badge}>{verdict.label}</Badge>
            </Card>

            <Card className="space-y-3">
              <p className="font-black">シフト案の自動作成</p>
              <div className="flex gap-2">
                <Chip active={fillMode === "fair"} onClick={() => setFillMode("fair")}>
                  公平性を優先
                </Chip>
                <Chip active={fillMode === "cost"} onClick={() => setFillMode("cost")}>
                  コストを優先
                </Chip>
              </div>
              <p className="text-xs text-slate-500">
                {fillMode === "fair"
                  ? "土日祝・遅番の回数が少ない人から順に割り当てます。"
                  : "追加コストが小さい人（所定時間内の常勤など）から割り当てます。"}
                「勤務可能な枠」、週40時間、6連勤までを守ります。
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => runFill(false)}
                  className="rounded-full bg-emerald-600 p-3 text-sm font-black text-white"
                >
                  不足を自動補充
                </button>
                <button
                  type="button"
                  onClick={() => runFill(true)}
                  className="rounded-full bg-slate-900 p-3 text-sm font-black text-white"
                >
                  全部つくり直す
                </button>
              </div>
              <button
                type="button"
                onClick={clearMonth}
                className="w-full rounded-full p-2 text-sm font-bold text-red-600 ring-1 ring-red-200"
              >
                この月のシフトを消す
              </button>
            </Card>

            <Card className="!p-3">
              <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold">
                {DOW_LABELS.map((label, i) => (
                  <span key={label} className={i === 5 ? "text-sky-600" : i === 6 ? "text-red-500" : "text-slate-500"}>
                    {label}
                  </span>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {Array.from({ length: leadBlank }, (_, i) => (
                  <span key={`blank-${i}`} />
                ))}
                {analysis.dates.map((date) => {
                  const key = ymd(date);
                  const dow = dowOf(date);
                  const flag = flags[key];
                  const status = analysis.dayStatus[key] ?? [0, 0, 0];
                  const short = analysis.dayShort[key] ?? 0;
                  const closed = flag === "closed" || status.every((s) => s === 0);
                  const dateTone =
                    flag === "holiday" || dow === 6 ? "text-red-500" : dow === 5 ? "text-sky-600" : "text-slate-800";
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDateSheet(key)}
                      className={`min-h-[3.75rem] rounded-lg p-1 text-center ring-1 ${
                        closed ? "bg-slate-100 ring-slate-200" : "bg-white ring-black/10"
                      }`}
                    >
                      <span className={`block text-xs font-black ${dateTone}`}>{date.getDate()}</span>
                      <span className="mt-1 flex justify-center gap-0.5">
                        {status.map((s, i) => (
                          <span key={i} className={`h-1.5 w-2.5 rounded-sm ${STATUS_COLOR[s]}`} />
                        ))}
                      </span>
                      <span className="mt-0.5 block text-[9px] font-bold leading-3 text-red-600">
                        {flag === "closed" ? "休診" : short > 0 ? `不足${short}` : flag === "holiday" ? "祝" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                <span>
                  <i className="mr-1 inline-block h-2 w-3 rounded-sm bg-emerald-500" />
                  充足
                </span>
                <span>
                  <i className="mr-1 inline-block h-2 w-3 rounded-sm bg-red-500" />
                  不足
                </span>
                <span>
                  <i className="mr-1 inline-block h-2 w-3 rounded-sm bg-amber-400" />
                  過剰
                </span>
                <span>
                  <i className="mr-1 inline-block h-2 w-3 rounded-sm bg-slate-200" />
                  診療なし
                </span>
                <span>左から {settings.slots.map((s) => s.name).join("・")}</span>
              </div>
            </Card>
            <p className="text-center text-xs text-slate-500">日付をタップすると、その日のシフトを編集できます。</p>
          </>
        )}

        {/* ================= 公平性 ================= */}
        {tab === "fairness" && (
          <>
            <Card className="space-y-3">
              <p className="text-xs font-bold text-slate-500">比較する職種</p>
              <div className="flex flex-wrap gap-2">
                <Chip active={fairRole === "all"} onClick={() => setFairRole("all")}>
                  全職種
                </Chip>
                {ROLES.map((r) => (
                  <Chip key={r} active={fairRole === r} onClick={() => setFairRole(r)}>
                    {r}
                  </Chip>
                ))}
              </div>
              <p className="pt-1 text-xs font-bold text-slate-500">雇用形態</p>
              <div className="flex gap-2">
                <Chip active={fairEmp === "all"} onClick={() => setFairEmp("all")}>
                  全員
                </Chip>
                <Chip active={fairEmp === "常勤"} onClick={() => setFairEmp("常勤")}>
                  常勤
                </Chip>
                <Chip active={fairEmp === "パート"} onClick={() => setFairEmp("パート")}>
                  パート
                </Chip>
              </div>
              <p className="text-xs text-slate-500">
                同じ職種・同じ雇用形態の中で比べると、偏りが見つけやすくなります。
              </p>
            </Card>

            {group.length === 0 ? (
              <Empty>比較できるスタッフがいません。条件を変えるか、スタッフを登録してください。</Empty>
            ) : (
              <>
                <Card>
                  <div className="flex items-center justify-between">
                    <p className="font-black">総合スコア（土日祝＋遅番）</p>
                    <p className={`text-3xl font-black ${scoreTone(overall).text}`}>{overall ?? "—"}</p>
                  </div>
                  <p className={`mt-1 text-sm font-bold ${scoreTone(overall).text}`}>{scoreTone(overall).label}</p>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    {fairMetrics.map((m) => (
                      <div key={m.key} className="rounded-xl bg-slate-50 p-3">
                        <p className="text-[11px] text-slate-500">{m.label}</p>
                        <p className={`text-xl font-black ${scoreTone(m.score).text}`}>{m.score ?? "—"}</p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    100に近いほど均等です（人ごとのばらつきの大きさから算出）。
                  </p>
                </Card>

                {group.length < 2 && (
                  <Empty>比較対象が1人だけです。2人以上いると偏りを判定できます。</Empty>
                )}

                {insights.length > 0 && (
                  <Card>
                    <p className="font-black">偏りのポイント</p>
                    <ul className="mt-3 space-y-2">
                      {insights.map((text, i) => (
                        <li key={i} className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                          {text}
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}

                {fairMetrics.map((m) => (
                  <Card key={m.key}>
                    <div className="flex items-end justify-between">
                      <p className="font-black">{m.label}</p>
                      <p className="text-xs text-slate-500">
                        平均 {Number(m.mean.toFixed(1))}
                        {m.unit}
                      </p>
                    </div>
                    <div className="mt-3 space-y-2.5">
                      {group.map((s) => {
                        const v = m.get(s);
                        const high = v - m.mean >= (m.key === "hours" ? 8 : 1) && v > m.mean * 1.3;
                        const low = m.mean - v >= (m.key === "hours" ? 8 : 1) && v < m.mean * 0.7;
                        return (
                          <div key={s.id}>
                            <div className="flex justify-between text-sm">
                              <span className="font-bold">{s.name}</span>
                              <span className="font-black">
                                {Number(v.toFixed(1))}
                                <span className="text-xs font-normal text-slate-400"> {m.unit}</span>
                              </span>
                            </div>
                            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className={`h-full rounded-full ${
                                  high ? "bg-amber-500" : low ? "bg-sky-400" : "bg-emerald-500"
                                }`}
                                style={{ width: `${m.max > 0 ? (v / m.max) * 100 : 0}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="mt-3 text-[11px] text-slate-400">橙：平均より多い　水色：平均より少ない</p>
                  </Card>
                ))}

                <Card>
                  <p className="font-black">曜日別の出勤日数（ヒートマップ）</p>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[460px] border-separate border-spacing-1 text-center text-xs">
                      <thead>
                        <tr className="text-slate-500">
                          <th className="text-left font-bold">スタッフ</th>
                          {DOW_LABELS.map((label, i) => (
                            <th key={label} className={`font-bold ${i === 5 ? "text-sky-600" : i === 6 ? "text-red-500" : ""}`}>
                              {label}
                            </th>
                          ))}
                          <th className="font-bold">遅番</th>
                          <th className="font-bold">時間</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.map((s) => {
                          const st = stats[s.id];
                          return (
                            <tr key={s.id}>
                              <td className="whitespace-nowrap text-left font-bold">{s.name}</td>
                              {st.byDow.map((v, i) => (
                                <td
                                  key={i}
                                  className="rounded-md py-2 font-bold"
                                  style={{
                                    backgroundColor:
                                      v > 0 ? `rgba(16, 185, 129, ${0.15 + (v / heatMax) * 0.7})` : "#f1f5f9",
                                    color: v / heatMax > 0.6 ? "#fff" : "#0f172a",
                                  }}
                                >
                                  {v}
                                </td>
                              ))}
                              <td className="rounded-md bg-indigo-50 py-2 font-bold text-indigo-800">{st.lateSlots}</td>
                              <td className="rounded-md bg-slate-100 py-2 font-bold">{Number(st.hours.toFixed(0))}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    土日祝は、土曜・日曜と「祝日（休日扱い）」に設定した日を数えています。
                  </p>
                </Card>
              </>
            )}
          </>
        )}

        {/* ================= スタッフ ================= */}
        {tab === "staff" && (
          <>
            {monthNav}
            <button
              type="button"
              onClick={() => setStaffForm({ id: null })}
              className="w-full rounded-full bg-slate-900 p-4 font-black text-white"
            >
              ＋ スタッフを追加
            </button>
            {staff.length === 0 ? (
              <Empty>スタッフが登録されていません。上のボタンから追加してください。</Empty>
            ) : (
              staff.map((s) => {
                const st = stats[s.id];
                return (
                  <Card key={s.id} className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-lg font-black">{s.name}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Badge className={ROLE_BADGE[s.role]}>{s.role}</Badge>
                          <Badge className="bg-slate-100 text-slate-700">{s.employment}</Badge>
                          {!s.countInLabor && <Badge className="bg-slate-100 text-slate-500">率に含めない</Badge>}
                          {s.excludeFairness && <Badge className="bg-slate-100 text-slate-500">公平性の対象外</Badge>}
                        </div>
                      </div>
                      <p className="shrink-0 text-right text-sm font-bold text-slate-500">
                        {s.employment === "常勤" ? `月給 ${yen(s.monthlyPay)}` : `時給 ${yen(s.hourlyWage)}`}
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-slate-50 p-2">
                        <p className="text-[11px] text-slate-500">労働時間</p>
                        <p className="font-black">{Number(st.hours.toFixed(1))}h</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <p className="text-[11px] text-slate-500">出勤日数</p>
                        <p className="font-black">{st.days}日</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-2">
                        <p className="text-[11px] text-slate-500">人件費</p>
                        <p className="font-black">{yen(st.total)}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setStaffForm({ id: s.id })}
                        className="flex-1 rounded-full bg-slate-100 p-3 text-sm font-bold"
                      >
                        編集
                      </button>
                      <button
                        type="button"
                        onClick={() => removeStaff(s)}
                        className="flex-1 rounded-full bg-slate-100 p-3 text-sm font-bold text-red-600"
                      >
                        削除
                      </button>
                    </div>
                  </Card>
                );
              })
            )}
          </>
        )}

        {/* ================= 設定 ================= */}
        {tab === "settings" && (
          <>
            <h1 className="text-2xl font-black">設定</h1>

            <Card className="space-y-4">
              <h2 className="font-black">売上目標と人件費ライン</h2>
              <NumberField
                label="月間売上目標（円）"
                value={settings.salesTarget}
                onChange={(v) => updateSettings({ salesTarget: v })}
                suffix="円"
                step={100000}
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="適正ライン 下限"
                  value={settings.ratioMin}
                  onChange={(v) => updateSettings({ ratioMin: v })}
                  suffix="%"
                />
                <NumberField
                  label="適正ライン 上限"
                  value={settings.ratioMax}
                  onChange={(v) => updateSettings({ ratioMax: v })}
                  suffix="%"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="法定福利費の率"
                  value={settings.insuranceRate}
                  onChange={(v) => updateSettings({ insuranceRate: v })}
                  suffix="%"
                  step={0.5}
                />
                <NumberField
                  label="残業の割増率"
                  value={settings.overtimeRate}
                  onChange={(v) => updateSettings({ overtimeRate: v })}
                  suffix="%"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="遅番手当（1枠）"
                  value={settings.lateAllowance}
                  onChange={(v) => updateSettings({ lateAllowance: v })}
                  suffix="円"
                  step={100}
                />
                <NumberField
                  label="休日手当（1枠）"
                  value={settings.holidayAllowance}
                  onChange={(v) => updateSettings({ holidayAllowance: v })}
                  suffix="円"
                  step={100}
                />
              </div>
              <p className="text-xs text-slate-500">
                法定福利費は、各スタッフで「事業主負担を計上する」にした人の支給総額にかけます。
                残業は、常勤が月の所定時間を超えた分を「月給÷所定時間×割増」で計算します。
              </p>
            </Card>

            <Card className="space-y-4">
              <h2 className="font-black">時間帯の設定</h2>
              <label className="block text-sm font-bold">
                この時刻以降に終わる枠を「遅番」とする
                <input
                  type="time"
                  value={settings.lateThreshold}
                  onChange={(e) => updateSettings({ lateThreshold: e.target.value || "19:00" })}
                  className={`mt-2 block font-normal ${FIELD}`}
                />
              </label>
              {settings.slots.map((slot, i) => (
                <div key={slot.id} className="space-y-2 rounded-xl bg-slate-50 p-3">
                  <input
                    value={slot.name}
                    onChange={(e) => updateSlot(i, { name: e.target.value })}
                    aria-label="時間帯の名前"
                    className="w-full rounded-lg bg-white p-2.5 font-bold"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      value={slot.start}
                      onChange={(e) => updateSlot(i, { start: e.target.value || slot.start })}
                      aria-label="開始"
                      className="min-w-0 flex-1 rounded-lg bg-white p-2.5"
                    />
                    <span>〜</span>
                    <input
                      type="time"
                      value={slot.end}
                      onChange={(e) => updateSlot(i, { end: e.target.value || slot.end })}
                      aria-label="終了"
                      className="min-w-0 flex-1 rounded-lg bg-white p-2.5"
                    />
                  </div>
                  <p className="text-xs text-slate-500">
                    {slotHours(slot)}時間
                    {isLate(slot, settings.lateThreshold) && (
                      <span className="ml-2 font-bold text-indigo-700">遅番として集計</span>
                    )}
                  </p>
                </div>
              ))}
            </Card>

            <Card className="space-y-4">
              <h2 className="font-black">曜日・時間帯ごとの必要人数</h2>
              <div className="flex flex-wrap gap-2">
                {ROLES.map((r) => (
                  <Chip key={r} active={needRole === r} onClick={() => setNeedRole(r)}>
                    {r}
                  </Chip>
                ))}
              </div>
              <div className="grid grid-cols-[1.75rem_repeat(3,1fr)] gap-1.5 text-center">
                <span />
                {settings.slots.map((s) => (
                  <span key={s.id} className="truncate text-[11px] font-bold text-slate-500">
                    {s.name}
                  </span>
                ))}
                {DOW_LABELS.map((label, d) => (
                  <Fragment key={label}>
                    <span
                      className={`flex items-center justify-center text-xs font-bold ${
                        d === 5 ? "text-sky-600" : d === 6 ? "text-red-500" : "text-slate-500"
                      }`}
                    >
                      {label}
                    </span>
                    {settings.slots.map((s, si) => {
                      const n = settings.need[needRole][d][si];
                      return (
                        <div
                          key={s.id}
                          className={`flex items-center justify-between rounded-xl px-1 py-1 ${
                            n > 0 ? "bg-emerald-50" : "bg-slate-100"
                          }`}
                        >
                          <button
                            type="button"
                            aria-label={`${label}曜 ${s.name} を減らす`}
                            onClick={() => setNeed(needRole, d, si, -1)}
                            className="h-8 w-7 rounded-lg bg-white font-black"
                          >
                            −
                          </button>
                          <span className="font-black">{n}</span>
                          <button
                            type="button"
                            aria-label={`${label}曜 ${s.name} を増やす`}
                            onClick={() => setNeed(needRole, d, si, 1)}
                            className="h-8 w-7 rounded-lg bg-white font-black"
                          >
                            ＋
                          </button>
                        </div>
                      );
                    })}
                  </Fragment>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                職種ごとに設定します。すべて0の曜日は休診日として扱います。
                {yy}年{mm}月の必要人数は合計 {needThisMonth} 枠です。
              </p>
            </Card>

            <Card className="space-y-3">
              <h2 className="font-black">データ</h2>
              <p className="text-xs text-slate-500">
                この画面のデータは、この端末のブラウザに保存されています。
              </p>
              <button type="button" onClick={resetSample} className="w-full rounded-full bg-slate-100 p-3 text-sm font-bold">
                サンプルデータに戻す
              </button>
              <button
                type="button"
                onClick={resetEmpty}
                className="w-full rounded-full p-3 text-sm font-bold text-red-600 ring-1 ring-red-200"
              >
                スタッフとシフトを空にして始める
              </button>
            </Card>
          </>
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 bottom-6 z-50 mx-auto max-w-sm rounded-2xl bg-slate-900 px-5 py-3 text-center text-sm font-bold text-white shadow-xl"
        >
          {toast}
        </div>
      )}

      {dateSheet && (
        <DateSheet
          dateKey={dateSheet}
          data={data}
          onToggle={toggleAssign}
          onFlag={setFlag}
          onClose={() => setDateSheet(null)}
        />
      )}

      {staffForm && (
        <Sheet
          title={staffForm.id ? "スタッフを編集" : "スタッフを追加"}
          onClose={() => setStaffForm(null)}
          closeOnBackdrop={false}
        >
          <StaffForm
            key={staffForm.id ?? "new"}
            initial={staffForm.id ? staff.find((s) => s.id === staffForm.id) : undefined}
            slots={settings.slots}
            onSave={saveStaff}
          />
        </Sheet>
      )}
    </div>
  );
}