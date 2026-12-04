"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";

/* =========================================================
   型定義・定数
========================================================= */

const SETTINGS_KEY = "myLifeQuest_docSettings";
const HISTORY_KEY = "myLifeQuest_docHistory";
const HISTORY_LIMIT = 30;

type DocKey = "referral" | "reply" | "certificate" | "lifestyle" | "nutrition";
type Style = "prose" | "bullets";
type Tab = "input" | "draft" | "history" | "clinic";
type Values = Record<string, string>;

type Clinic = {
  name: string;
  dept: string;
  doctor: string;
  address: string;
  tel: string;
  fax: string;
};

type Settings = { clinic: Clinic; style: Style };

type FieldKind = "text" | "area" | "date" | "select" | "multi" | "number";

type FieldDef = {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  half?: boolean;
  placeholder?: string;
  options?: string[];
  defaultValue?: string;
  phrases?: string[];
};

type Ctx = { v: Values; clinic: Clinic; style: Style; missing: string[] };

type DocDef = {
  key: DocKey;
  label: string;
  short: string;
  desc: string;
  fields: FieldDef[];
  build: (c: Ctx) => string;
};

type HistoryItem = {
  id: string;
  savedAt: string;
  docKey: DocKey;
  patientName: string;
  values: Values;
  style: Style;
  text: string;
};

const DEFAULT_CLINIC: Clinic = { name: "", dept: "", doctor: "", address: "", tel: "", fax: "" };
const DEFAULT_SETTINGS: Settings = { clinic: DEFAULT_CLINIC, style: "prose" };

const FIELD = "w-full rounded-xl bg-slate-100 p-3 text-base font-normal";

/* =========================================================
   日付・文字列の共通関数
========================================================= */

const pad = (n: number) => String(n).padStart(2, "0");

function ymd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function todayIso() {
  return ymd(new Date());
}

function parseIso(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

const ERAS = [
  { name: "令和", start: new Date(2019, 4, 1) },
  { name: "平成", start: new Date(1989, 0, 8) },
  { name: "昭和", start: new Date(1926, 11, 25) },
  { name: "大正", start: new Date(1912, 6, 30) },
  { name: "明治", start: new Date(1868, 9, 23) },
];

// 和暦（例：令和8年12月3日）
function wareki(d: Date) {
  const era = ERAS.find((e) => d.getTime() >= e.start.getTime());
  if (!era) return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  const year = d.getFullYear() - era.start.getFullYear() + 1;
  return `${era.name}${year === 1 ? "元" : year}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function ageOf(birth: Date, ref: Date) {
  let age = ref.getFullYear() - birth.getFullYear();
  const beforeBirthday =
    ref.getMonth() < birth.getMonth() ||
    (ref.getMonth() === birth.getMonth() && ref.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return Math.max(0, age);
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function num(s: string) {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function calcBmi(heightCm: number, weightKg: number) {
  if (!heightCm || !weightKg) return "";
  const m = heightCm / 100;
  return (weightKg / (m * m)).toFixed(1);
}

function multiList(s: string) {
  return s.split("|").filter(Boolean);
}

/* =========================================================
   文書生成の部品
========================================================= */

const g = (v: Values, k: string) => (v[k] ?? "").trim();

// 行頭の「・」「-」「1.」「①」などを取り除く（3.5kg のような数値は残す）
const BULLET_RE =
  /^[\s\u3000]*(?:[・･\-–—*＊•●○◯■□▶▷▸]+|[0-9０-９]+[.)．、）](?![0-9０-９])|[①-⑩])?\s*/;

function lines(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(BULLET_RE, "").trim())
    .filter(Boolean);
}

function endSentence(l: string) {
  return /[。！？!?]$/.test(l) ? l : `${l}。`;
}

function appendLine(value: string, line: string) {
  const base = value.replace(/\s+$/, "");
  if (lines(base).includes(line)) return value;
  return base ? `${base}\n${line}` : line;
}

function miss(c: Ctx, label: string) {
  if (!c.missing.includes(label)) c.missing.push(label);
  return `【要確認：${label}】`;
}

function req(c: Ctx, label: string, value: string) {
  return value.trim() ? value.trim() : miss(c, label);
}

// narr：経過などの文章向け（文章形式なら文でつなぐ）／list：常に箇条書き
function fmtBlock(c: Ctx, text: string, kind: "narr" | "list") {
  const ls = lines(text);
  if (ls.length === 0) return "";
  if (kind === "narr" && c.style === "prose") return ls.map(endSentence).join("");
  return ls.map((l) => `・${l}`).join("\n");
}

function section(title: string, body: string) {
  return body ? `【${title}】\n${body}` : "";
}

function reqSection(c: Ctx, title: string, text: string, kind: "narr" | "list") {
  const body = fmtBlock(c, text, kind);
  return section(title, body || miss(c, title));
}

function docDateOf(c: Ctx) {
  return parseIso(g(c.v, "docDate")) ?? new Date();
}

function patientBlock(c: Ctx, honorific: string, nameLabel = "患者氏名") {
  const v = c.v;
  const name = req(c, "患者氏名", g(v, "patientName"));
  const kana = g(v, "kana");
  const birth = parseIso(g(v, "birth"));
  const birthText = birth
    ? `${wareki(birth)}生（満${ageOf(birth, docDateOf(c))}歳）`
    : miss(c, "生年月日");
  const rows = [
    `${nameLabel}：${name}${kana ? `（${kana}）` : ""}${honorific ? `　${honorific}` : ""}`,
    `生年月日：${birthText}`,
  ];
  if (g(v, "sex")) rows.push(`性別：${g(v, "sex")}`);
  if (g(v, "pid")) rows.push(`患者ID：${g(v, "pid")}`);
  if (g(v, "address")) rows.push(`住所：${g(v, "address")}`);
  return rows.join("\n");
}

function clinicBlock(c: Ctx, lastLine: string) {
  const cl = c.clinic;
  const rows = [cl.name.trim() || miss(c, "医療機関名（「医療機関」タブで設定）")];
  if (cl.address.trim()) rows.push(cl.address.trim());
  const contact = [cl.tel.trim() && `TEL ${cl.tel.trim()}`, cl.fax.trim() && `FAX ${cl.fax.trim()}`]
    .filter(Boolean)
    .join("　");
  if (contact) rows.push(contact);
  rows.push(lastLine);
  return rows.join("\n");
}

function doctorLine(c: Ctx) {
  const cl = c.clinic;
  const dept = cl.dept.trim();
  const doctor = cl.doctor.trim() || miss(c, "医師名（「医療機関」タブで設定）");
  return `${dept ? `${dept}　` : ""}医師　${doctor}　　印`;
}

function join(parts: string[]) {
  return parts.filter(Boolean).join("\n\n");
}

/* =========================================================
   各文書のテンプレート
========================================================= */

function buildReferral(c: Ctx) {
  const v = c.v;
  const toClinic = req(c, "紹介先医療機関", g(v, "toClinic"));
  const dept = g(v, "toDept");
  const doctor = g(v, "toDoctor");
  const recipient = `${toClinic}\n${dept ? `${dept}　` : ""}${doctor ? `${doctor} 先生` : "御担当医 先生"}　御机下`;
  const greeting =
    "いつもお世話になっております。\n下記の患者さんについて、ご紹介申し上げます。\nご多忙のところ恐縮ですが、ご高診のほどよろしくお願い申し上げます。";

  return join([
    "診療情報提供書（紹介状）",
    wareki(docDateOf(c)),
    recipient,
    clinicBlock(c, doctorLine(c)),
    greeting,
    patientBlock(c, "殿"),
    reqSection(c, "傷病名", g(v, "diagnosis"), "list"),
    reqSection(c, "紹介目的", g(v, "purpose"), "narr"),
    section("症状経過", fmtBlock(c, g(v, "history"), "narr")),
    section("既往歴・家族歴", fmtBlock(c, g(v, "pastHistory"), "narr")),
    section("検査結果・所見", fmtBlock(c, g(v, "findings"), "list")),
    section("現在の処方", fmtBlock(c, g(v, "meds"), "list")),
    section("アレルギー・副作用歴", req(c, "アレルギー・副作用歴", g(v, "allergy"))),
    section("備考", fmtBlock(c, g(v, "remarks"), "narr")),
    "以上",
  ]);
}

function buildReply(c: Ctx) {
  const v = c.v;
  const fromClinic = req(c, "紹介元医療機関", g(v, "fromClinic"));
  const dept = g(v, "fromDept");
  const doctor = g(v, "fromDoctor");
  const recipient = `${fromClinic}\n${dept ? `${dept}　` : ""}${doctor ? `${doctor} 先生` : "御担当医 先生"}　御机下`;
  const refDate = parseIso(g(v, "referralDate"));
  const greeting = `このたびは、ご紹介いただき誠にありがとうございました。\n${
    refDate ? `${wareki(refDate)}にご紹介いただいた` : "ご紹介いただいた"
  }下記の患者さんにつきまして、診察の結果をご報告申し上げます。`;

  return join([
    "診療情報提供書（返書）",
    wareki(docDateOf(c)),
    recipient,
    clinicBlock(c, doctorLine(c)),
    greeting,
    patientBlock(c, "殿"),
    reqSection(c, "診断", g(v, "diagnosis"), "list"),
    section("診察・検査所見", fmtBlock(c, g(v, "findings"), "list")),
    section("実施した治療・指導", fmtBlock(c, g(v, "treatment"), "list")),
    section("処方内容", fmtBlock(c, g(v, "meds"), "list")),
    reqSection(c, "今後の方針", g(v, "plan"), "narr"),
    section("備考", fmtBlock(c, g(v, "remarks"), "narr")),
    "今後ともよろしくお願い申し上げます。\n以上",
  ]);
}

function buildCertificate(c: Ctx) {
  const v = c.v;
  const type = g(v, "purposeType") || "休職（療養が必要）";
  const from = parseIso(g(v, "fromDate"));
  const to = parseIso(g(v, "toDate"));
  const span = from && to ? Math.round((to.getTime() - from.getTime()) / 86400000) + 1 : 0;
  if (from && to && span <= 0) miss(c, "期間（終了日が開始日より前になっています）");
  const spanText = span > 0 ? `（${span}日間）` : "";
  const consideration = fmtBlock(c, g(v, "consideration"), "list");
  const remarks = fmtBlock(c, g(v, "remarks"), "narr");

  let opinion = "";
  if (type.startsWith("休職")) {
    if (from && to && span > 0) {
      opinion = `上記疾病により、${wareki(from)}から${wareki(to)}まで${spanText}、休職のうえ自宅療養を要する見込みです。`;
    } else if (from) {
      opinion = `上記疾病により、${wareki(from)}より休職のうえ療養を要します。（療養期間は経過をみて再評価します。）`;
    } else {
      opinion = `上記疾病により、${miss(c, "休職期間（開始日・終了日）")}休職のうえ自宅療養を要する見込みです。`;
    }
  } else if (type.startsWith("復職")) {
    opinion = from
      ? `症状は改善し、${wareki(from)}より就労可能と判断します。${consideration ? "ただし、下記の配慮を要します。" : ""}`
      : `症状は改善し、${miss(c, "就労可能日（開始日欄）")}より就労可能と判断します。`;
  } else if (type.startsWith("就労上")) {
    const period = from && to && span > 0 ? `（${wareki(from)}から${wareki(to)}まで）` : "";
    opinion = `就労にあたっては、下記の配慮が望ましいと考えます。${period}`;
    if (!consideration) miss(c, "就労・就学上の配慮");
  } else if (type.startsWith("休学")) {
    if (from && to && span > 0) {
      opinion = `上記疾病により、${wareki(from)}から${wareki(to)}まで${spanText}、通学を控えて自宅療養を要する見込みです。`;
    } else {
      opinion = `上記疾病により、${miss(c, "休学・欠席の期間（開始日・終了日）")}通学を控えて自宅療養を要する見込みです。`;
    }
  } else if (!remarks) {
    opinion = miss(c, "意見の内容（備考欄に入力）");
  }

  const info: string[] = [patientBlock(c, "", "氏名")];
  if (g(v, "occupation")) info.push(`職業・所属：${g(v, "occupation")}`);
  const firstVisit = parseIso(g(v, "firstVisit"));
  const submitTo = g(v, "submitTo");

  return join([
    "診　断　書",
    submitTo ? `（提出先：${submitTo}）` : "",
    info.join("\n"),
    reqSection(c, "病名", g(v, "diagnosis"), "list"),
    firstVisit ? section("初診日", wareki(firstVisit)) : "",
    section("現在の状態・経過", fmtBlock(c, g(v, "status"), "narr")),
    section("意見", opinion),
    section("就労・就学上の配慮", consideration),
    section("備考", remarks),
    "上記のとおり診断いたします。",
    wareki(docDateOf(c)),
    clinicBlock(c, doctorLine(c)),
  ]);
}

function buildLifestyle(c: Ctx) {
  const v = c.v;
  const kind = g(v, "planType") || "初回";
  const diseases = multiList(g(v, "diseases"));
  const bmi = calcBmi(num(g(v, "height")), num(g(v, "weight")));

  const measured: string[] = [];
  const push = (label: string, val: string, unit: string) => {
    if (val) measured.push(`・${label} ${val}${unit}`);
  };
  push("身長", g(v, "height"), "cm");
  push("体重", g(v, "weight"), "kg");
  if (bmi) measured.push(`・BMI ${bmi}`);
  push("腹囲", g(v, "waist"), "cm");
  const sys = g(v, "bpSys");
  const dia = g(v, "bpDia");
  if (sys || dia) measured.push(`・血圧 ${sys || "－"}/${dia || "－"}mmHg`);
  push("HbA1c", g(v, "hba1c"), "%");
  push("血糖", g(v, "glucose"), "mg/dL");
  push("LDLコレステロール", g(v, "ldl"), "mg/dL");
  push("HDLコレステロール", g(v, "hdl"), "mg/dL");
  push("中性脂肪", g(v, "tg"), "mg/dL");

  const goals: string[] = [];
  if (g(v, "goalWeight")) goals.push(`・体重 ${g(v, "goalWeight")}kg`);
  if (g(v, "goalBp")) goals.push(`・血圧 ${g(v, "goalBp")}mmHg`);
  if (g(v, "goalHba1c")) goals.push(`・HbA1c ${g(v, "goalHba1c")}%`);
  const goalOther = fmtBlock(c, g(v, "goalOther"), "list");
  if (goalOther) goals.push(goalOther);

  const sub = (title: string, body: string) => (body ? `■${title}\n${body}` : "");
  const planBody = [
    sub("食事", fmtBlock(c, g(v, "diet"), "list")),
    sub("運動", fmtBlock(c, g(v, "exercise"), "list")),
    sub("たばこ", g(v, "smoking") ? `・${g(v, "smoking")}` : ""),
    sub("その他（仕事・睡眠・飲酒など）", fmtBlock(c, g(v, "other"), "list")),
  ]
    .filter(Boolean)
    .join("\n");

  const nextVisit = parseIso(g(v, "nextVisit"));
  const focus = multiList(g(v, "focus")).join("、");

  return join([
    `生活習慣病 療養計画書（${kind}用）`,
    wareki(docDateOf(c)),
    patientBlock(c, "殿"),
    section("対象疾患", diseases.length ? diseases.map((d) => `・${d}`).join("\n") : miss(c, "対象疾患")),
    section("現在の検査値・測定値", measured.join("\n")),
    section("目標", goals.join("\n")),
    section("重点を置く領域", focus),
    section("具体的な療養計画", planBody || miss(c, "具体的な療養計画（食事・運動など）")),
    section("検査・指導の予定", fmtBlock(c, g(v, "tests"), "list")),
    nextVisit ? section("次回予約", wareki(nextVisit)) : "",
    "＜説明・同意＞\n上記の療養計画について、医師から説明を受け、内容を理解しました。\n患者署名：＿＿＿＿＿＿＿＿＿＿＿＿＿＿　　日付：＿＿＿＿＿＿＿＿",
    clinicBlock(c, doctorLine(c)),
  ]);
}

function buildNutrition(c: Ctx) {
  const v = c.v;
  const guideDate = parseIso(g(v, "guideDate"));
  const dietitian = req(c, "管理栄養士名", g(v, "dietitian"));
  const bmi = calcBmi(num(g(v, "height")), num(g(v, "weight")));

  const info = [
    `指導日：${guideDate ? wareki(guideDate) : miss(c, "指導日")}`,
    `指導形態：${g(v, "format") || "個別・初回"}`,
    `実施者：管理栄養士　${dietitian}`,
  ];
  if (g(v, "duration")) info.push(`指導時間：${g(v, "duration")}`);

  const body: string[] = [];
  if (g(v, "height")) body.push(`・身長 ${g(v, "height")}cm`);
  if (g(v, "weight")) body.push(`・体重 ${g(v, "weight")}kg`);
  if (bmi) body.push(`・BMI ${bmi}`);

  return join([
    "栄養指導報告書",
    info.join("\n"),
    patientBlock(c, ""),
    reqSection(c, "指導の目的・対象疾患", g(v, "reason"), "narr"),
    section("身体計測", body.join("\n")),
    section("食事摂取状況", fmtBlock(c, g(v, "intake"), "narr")),
    section("栄養上の課題", fmtBlock(c, g(v, "issues"), "list")),
    reqSection(c, "指導内容", g(v, "guidance"), "list"),
    section("行動目標", fmtBlock(c, g(v, "goals"), "list")),
    section("次回予定", g(v, "nextPlan")),
    section("医師への申し送り", fmtBlock(c, g(v, "noteToDoctor"), "narr")),
    clinicBlock(c, `管理栄養士　${dietitian}`),
  ]);
}

/* =========================================================
   文書の種類と入力項目
========================================================= */

const PATIENT_FIELDS: FieldDef[] = [
  { key: "patientName", label: "患者氏名", kind: "text", required: true, placeholder: "例：山田 太郎" },
  { key: "kana", label: "ふりがな", kind: "text", half: true, placeholder: "例：やまだ たろう" },
  { key: "birth", label: "生年月日", kind: "date", required: true, half: true },
  { key: "sex", label: "性別", kind: "select", half: true, options: ["男性", "女性", "その他"] },
  { key: "pid", label: "患者ID", kind: "text", half: true, placeholder: "例：000123" },
  { key: "address", label: "住所（任意）", kind: "text" },
  { key: "docDate", label: "作成日", kind: "date", half: true },
];

const DOCS: DocDef[] = [
  {
    key: "referral",
    label: "紹介状（診療情報提供書）",
    short: "紹介状",
    desc: "他院・専門医への紹介",
    build: buildReferral,
    fields: [
      { key: "toClinic", label: "紹介先医療機関", kind: "text", required: true, placeholder: "例：○○総合病院" },
      { key: "toDept", label: "紹介先診療科", kind: "text", half: true, placeholder: "例：精神科" },
      { key: "toDoctor", label: "担当医（任意）", kind: "text", half: true, placeholder: "例：△△" },
      { key: "diagnosis", label: "傷病名", kind: "area", required: true, placeholder: "・うつ状態\n・不眠症" },
      {
        key: "purpose",
        label: "紹介目的",
        kind: "area",
        required: true,
        placeholder: "・専門的な評価と治療方針のご検討をお願いします",
        phrases: [
          "精査・加療をお願いいたします。",
          "専門的な評価・治療方針のご検討をお願いいたします。",
          "入院加療の適否についてご高診をお願いいたします。",
          "貴院での継続診療をお願いいたします。",
          "追加検査（画像・血液検査）をお願いいたします。",
        ],
      },
      {
        key: "history",
        label: "症状経過",
        kind: "area",
        placeholder: "・3か月前より不眠・食欲低下\n・仕事の負荷増大が契機\n・当院で2か月加療したが改善乏しい",
      },
      { key: "pastHistory", label: "既往歴・家族歴", kind: "area", placeholder: "・特記事項なし" },
      { key: "findings", label: "検査結果・所見", kind: "area", placeholder: "・血液検査：特記すべき異常なし" },
      { key: "meds", label: "現在の処方", kind: "area", placeholder: "・薬剤名 用量 用法" },
      {
        key: "allergy",
        label: "アレルギー・副作用歴",
        kind: "text",
        required: true,
        placeholder: "なし でも可",
        phrases: ["特記すべきアレルギーなし", "薬剤アレルギー：なし"],
      },
      {
        key: "remarks",
        label: "備考・お願い",
        kind: "area",
        phrases: [
          "ご高診の結果を、ご返信いただけますと幸いです。",
          "治療方針が定まりましたら、ご連絡いただけますと幸いです。",
        ],
      },
    ],
  },
  {
    key: "reply",
    label: "返書（紹介への返事）",
    short: "返書",
    desc: "紹介元へ診察結果を報告",
    build: buildReply,
    fields: [
      { key: "fromClinic", label: "紹介元医療機関", kind: "text", required: true, placeholder: "例：△△クリニック" },
      { key: "fromDept", label: "紹介元の診療科", kind: "text", half: true },
      { key: "fromDoctor", label: "紹介元の医師名", kind: "text", half: true },
      { key: "referralDate", label: "ご紹介を受けた日", kind: "date" },
      { key: "diagnosis", label: "診断", kind: "area", required: true, placeholder: "・適応障害" },
      { key: "findings", label: "診察・検査所見", kind: "area" },
      { key: "treatment", label: "実施した治療・指導", kind: "area", placeholder: "・支持的精神療法を実施" },
      { key: "meds", label: "処方内容（変更点を含む）", kind: "area" },
      {
        key: "plan",
        label: "今後の方針",
        kind: "area",
        required: true,
        phrases: [
          "今後は貴院にて継続診療をお願いいたします。",
          "当院での経過観察を継続いたします。",
          "症状増悪時は、あらためてご相談させてください。",
        ],
      },
      { key: "remarks", label: "備考", kind: "area" },
    ],
  },
  {
    key: "certificate",
    label: "診断書（職場・学校提出用）",
    short: "診断書",
    desc: "休職・復職・就労配慮など",
    build: buildCertificate,
    fields: [
      {
        key: "purposeType",
        label: "用途",
        kind: "select",
        required: true,
        defaultValue: "休職（療養が必要）",
        options: ["休職（療養が必要）", "復職（就労可能）", "就労上の配慮", "休学・欠席（学校提出）", "その他"],
      },
      { key: "submitTo", label: "提出先（任意）", kind: "text", half: true, placeholder: "例：株式会社○○ 人事部" },
      { key: "occupation", label: "職業・所属（任意）", kind: "text", half: true, placeholder: "例：会社員" },
      { key: "diagnosis", label: "病名", kind: "area", required: true, placeholder: "・抑うつ状態" },
      { key: "firstVisit", label: "初診日", kind: "date", half: true },
      { key: "fromDate", label: "開始日／就労可能日", kind: "date", half: true },
      { key: "toDate", label: "終了日", kind: "date", half: true },
      {
        key: "status",
        label: "現在の状態・経過",
        kind: "area",
        placeholder: "・不眠と抑うつ気分が持続し、通常業務の遂行が困難",
      },
      {
        key: "consideration",
        label: "就労・就学上の配慮",
        kind: "area",
        phrases: [
          "時間外労働の制限",
          "短時間勤務から段階的に復帰",
          "業務量の調整",
          "夜勤・出張の制限",
          "配置転換の検討",
        ],
      },
      { key: "remarks", label: "備考", kind: "area" },
    ],
  },
  {
    key: "lifestyle",
    label: "生活習慣病療養計画書",
    short: "療養計画書",
    desc: "高血圧・脂質異常・糖尿病",
    build: buildLifestyle,
    fields: [
      { key: "planType", label: "初回／継続", kind: "select", half: true, defaultValue: "初回", options: ["初回", "継続"] },
      { key: "nextVisit", label: "次回予約日", kind: "date", half: true },
      {
        key: "diseases",
        label: "対象疾患",
        kind: "multi",
        required: true,
        options: ["高血圧症", "脂質異常症", "糖尿病"],
      },
      { key: "height", label: "身長（cm）", kind: "number", half: true },
      { key: "weight", label: "体重（kg）", kind: "number", half: true },
      { key: "waist", label: "腹囲（cm）", kind: "number", half: true },
      { key: "bpSys", label: "収縮期血圧", kind: "number", half: true },
      { key: "bpDia", label: "拡張期血圧", kind: "number", half: true },
      { key: "hba1c", label: "HbA1c（%）", kind: "number", half: true },
      { key: "glucose", label: "血糖（mg/dL）", kind: "number", half: true },
      { key: "ldl", label: "LDL（mg/dL）", kind: "number", half: true },
      { key: "hdl", label: "HDL（mg/dL）", kind: "number", half: true },
      { key: "tg", label: "中性脂肪（mg/dL）", kind: "number", half: true },
      { key: "goalWeight", label: "目標体重（kg）", kind: "text", half: true },
      { key: "goalBp", label: "目標血圧", kind: "text", half: true, placeholder: "例：130/80未満" },
      { key: "goalHba1c", label: "目標HbA1c（%）", kind: "text", half: true },
      { key: "goalOther", label: "その他の目標", kind: "area" },
      { key: "focus", label: "重点を置く領域", kind: "multi", options: ["食事", "運動", "たばこ", "その他"] },
      {
        key: "diet",
        label: "食事の計画",
        kind: "area",
        phrases: ["食塩摂取量を1日6g未満にする", "野菜を毎食1皿以上とる", "夜遅い時間の食事を控える"],
      },
      {
        key: "exercise",
        label: "運動の計画",
        kind: "area",
        phrases: ["ウォーキングを1日30分、週3回以上", "日常生活で階段を使う"],
      },
      {
        key: "smoking",
        label: "たばこ",
        kind: "select",
        options: ["非喫煙", "過去に喫煙（現在は禁煙）", "喫煙中（禁煙の助言を実施）"],
      },
      { key: "other", label: "その他（仕事・睡眠・飲酒など）", kind: "area" },
      { key: "tests", label: "検査・指導の予定", kind: "area", placeholder: "・血液検査（3か月後）" },
    ],
  },
  {
    key: "nutrition",
    label: "栄養指導レポート",
    short: "栄養指導",
    desc: "管理栄養士の指導報告",
    build: buildNutrition,
    fields: [
      { key: "guideDate", label: "指導日", kind: "date", required: true, half: true },
      { key: "dietitian", label: "管理栄養士名", kind: "text", required: true, half: true },
      {
        key: "format",
        label: "指導形態",
        kind: "select",
        half: true,
        defaultValue: "個別・初回",
        options: ["個別・初回", "個別・継続", "集団"],
      },
      { key: "duration", label: "指導時間", kind: "text", half: true, placeholder: "例：30分" },
      { key: "reason", label: "指導の目的・対象疾患", kind: "area", required: true, placeholder: "・高血圧症に対する減塩指導" },
      { key: "height", label: "身長（cm）", kind: "number", half: true },
      { key: "weight", label: "体重（kg）", kind: "number", half: true },
      {
        key: "intake",
        label: "食事摂取状況",
        kind: "area",
        placeholder: "・朝：パンとコーヒー\n・昼：外食が多い\n・夜：22時頃に帰宅後に食事",
      },
      { key: "issues", label: "栄養上の課題", kind: "area", placeholder: "・外食による塩分過多" },
      {
        key: "guidance",
        label: "指導内容",
        kind: "area",
        required: true,
        phrases: ["食事記録の付け方を説明した", "減塩のポイント（汁物・加工食品）を説明した", "外食時のメニュー選択を指導した"],
      },
      { key: "goals", label: "行動目標", kind: "area", placeholder: "・ラーメンの汁は残す" },
      { key: "nextPlan", label: "次回予定", kind: "text", placeholder: "例：1か月後に継続指導" },
      { key: "noteToDoctor", label: "医師への申し送り", kind: "area" },
    ],
  },
];

function build(docKey: DocKey, values: Values, clinic: Clinic, style: Style) {
  const doc = DOCS.find((d) => d.key === docKey) ?? DOCS[0];
  const ctx: Ctx = { v: values, clinic, style, missing: [] };
  const text = doc.build(ctx);
  return { text, missing: ctx.missing };
}

/* =========================================================
   サンプル入力（動作確認用）
========================================================= */

const SAMPLE_PATIENT: Values = {
  patientName: "山田 太郎",
  kana: "やまだ たろう",
  birth: "1985-04-12",
  sex: "男性",
  pid: "000123",
};

const SAMPLE_DOC: Record<DocKey, Values> = {
  referral: {
    toClinic: "○○総合病院",
    toDept: "精神科",
    toDoctor: "△△",
    diagnosis: "・うつ状態\n・不眠症",
    purpose: "・抑うつ症状が遷延しており、専門的な評価と治療方針のご検討をお願いいたします。",
    history:
      "・3か月前より不眠、食欲低下、意欲低下が出現\n・仕事の負荷増大が契機\n・当院にて薬物療法と生活指導を2か月実施したが改善乏しい",
    pastHistory: "・既往歴、家族歴ともに特記事項なし",
    meds: "・エスシタロプラム 10mg 1日1回 夕食後",
    allergy: "特記すべきアレルギーなし",
    remarks: "ご高診の結果を、ご返信いただけますと幸いです。",
  },
  reply: {
    fromClinic: "△△クリニック",
    fromDoctor: "□□",
    referralDate: "2026-11-20",
    diagnosis: "・適応障害",
    findings: "・診察上、抑うつ気分と不安を認める",
    treatment: "・支持的精神療法を実施\n・生活リズムの調整を指導",
    plan: "・当院にて経過観察を継続いたします",
  },
  certificate: {
    purposeType: "休職（療養が必要）",
    submitTo: "株式会社○○ 人事部",
    occupation: "会社員",
    diagnosis: "・抑うつ状態",
    firstVisit: "2026-10-05",
    fromDate: "2026-12-04",
    toDate: "2027-01-31",
    status: "・不眠と抑うつ気分が持続し、通常業務の遂行が困難な状態",
  },
  lifestyle: {
    planType: "初回",
    diseases: "高血圧症|脂質異常症",
    height: "170",
    weight: "78",
    bpSys: "148",
    bpDia: "92",
    ldl: "152",
    goalWeight: "72",
    goalBp: "130/80未満",
    focus: "食事|運動",
    diet: "塩分を1日6g未満にする\n夜遅い時間の食事を控える",
    exercise: "ウォーキングを1日30分、週3回以上",
    smoking: "非喫煙",
    tests: "血液検査（3か月後）",
    nextVisit: "2027-01-07",
  },
  nutrition: {
    guideDate: "2026-12-03",
    dietitian: "◇◇",
    format: "個別・初回",
    duration: "30分",
    reason: "・高血圧症に対する減塩指導",
    height: "170",
    weight: "78",
    intake: "・朝：パンとコーヒー\n・昼：外食（ラーメン、定食）\n・夜：22時頃に帰宅後、揚げ物中心",
    issues: "・外食による塩分過多\n・夜遅い食事",
    guidance: "・減塩のポイント（汁物・加工食品）を説明した\n・外食時のメニュー選択を指導した",
    goals: "・ラーメンの汁は残す\n・夕食は21時までにとる",
    nextPlan: "1か月後に継続指導",
    noteToDoctor: "・減塩への意欲は高いが、外食が多く継続が課題",
  },
};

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

function FieldInput({
  def,
  value,
  onChange,
}: {
  def: FieldDef;
  value: string;
  onChange: (v: string) => void;
}) {
  const title = (
    <span className="block text-sm font-bold">
      {def.label}
      {def.required && <span className="ml-1.5 text-xs font-bold text-red-500">必須</span>}
    </span>
  );

  if (def.kind === "multi") {
    const selected = multiList(value);
    const toggle = (option: string) => {
      const next = selected.includes(option)
        ? selected.filter((x) => x !== option)
        : [...selected, option];
      onChange((def.options ?? []).filter((o) => next.includes(o)).join("|"));
    };
    return (
      <div>
        {title}
        <div className="mt-2 flex flex-wrap gap-2">
          {(def.options ?? []).map((o) => (
            <Chip key={o} active={selected.includes(o)} onClick={() => toggle(o)}>
              {o}
            </Chip>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <label className="block">
        {title}
        {def.kind === "area" ? (
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={4}
            placeholder={def.placeholder}
            className={`mt-2 ${FIELD}`}
          />
        ) : def.kind === "select" ? (
          <select
            value={value || def.defaultValue || ""}
            onChange={(e) => onChange(e.target.value)}
            className={`mt-2 ${FIELD}`}
          >
            {!def.defaultValue && <option value="">未選択</option>}
            {(def.options ?? []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={def.kind === "date" ? "date" : def.kind === "number" ? "number" : "text"}
            inputMode={def.kind === "number" ? "decimal" : undefined}
            step={def.kind === "number" ? "any" : undefined}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={def.placeholder}
            className={`mt-2 ${FIELD}`}
          />
        )}
      </label>
      {def.phrases && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {def.phrases.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onChange(def.kind === "area" ? appendLine(value, p) : p)}
              className="rounded-full bg-slate-100 px-3 py-1.5 text-left text-xs font-bold text-slate-700"
            >
              ＋ {p}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function isHistoryItem(x: unknown): x is HistoryItem {
  if (!x || typeof x !== "object") return false;
  const h = x as Partial<HistoryItem>;
  return (
    typeof h.id === "string" &&
    typeof h.savedAt === "string" &&
    typeof h.text === "string" &&
    typeof h.patientName === "string" &&
    typeof h.values === "object" &&
    h.values !== null &&
    DOCS.some((d) => d.key === h.docKey)
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

/* =========================================================
   メイン画面
========================================================= */

export default function DocumentDraftPage() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("input");
  const [docKey, setDocKey] = useState<DocKey>("referral");
  const [values, setValues] = useState<Values>({});
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [override, setOverride] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [toast, setToast] = useState("");

  /* ---------- 保存データの読み込み・保存 ---------- */
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Settings>;
        setSettings({
          clinic: { ...DEFAULT_CLINIC, ...(parsed.clinic ?? {}) },
          style: parsed.style === "bullets" ? "bullets" : "prose",
        });
      }
    } catch (error) {
      console.error("設定の読み込みに失敗しました", error);
    }
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) setHistory(parsed.filter(isHistoryItem));
      }
    } catch (error) {
      console.error("履歴の読み込みに失敗しました", error);
    }
    setValues({ docDate: todayIso() });
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.error("設定の保存に失敗しました", error);
    }
  }, [settings, ready]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (error) {
      console.error("履歴の保存に失敗しました", error);
    }
  }, [history, ready]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const built = useMemo(
    () => build(docKey, values, settings.clinic, settings.style),
    [docKey, values, settings.clinic, settings.style]
  );

  if (!ready) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-950 font-black text-white">
        読み込み中...
      </main>
    );
  }

  const doc = DOCS.find((d) => d.key === docKey) ?? DOCS[0];
  const text = override ?? built.text;
  const patientName = g(values, "patientName");

  /* ---------- 操作 ---------- */
  const setField = (key: string, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setOverride(null);
  };

  const updateClinic = (patch: Partial<Clinic>) =>
    setSettings((prev) => ({ ...prev, clinic: { ...prev.clinic, ...patch } }));

  const handleCopy = async () => {
    const ok = await copyText(text);
    if (!ok) {
      setToast("コピーに失敗しました。下書きの文字を選択してコピーしてください。");
    } else if (text.includes("【要確認")) {
      setToast("コピーしました。【要確認】の箇所が残っています。");
    } else {
      setToast("コピーしました。");
    }
  };

  const handleDownload = () => {
    const blob = new Blob(["\uFEFF" + text.replace(/\n/g, "\r\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = (patientName || "患者").replace(/[\\/:*?"<>|\s]/g, "");
    const date = (values.docDate || todayIso()).replace(/-/g, "");
    link.href = url;
    link.download = `${doc.short}_${safeName}_${date}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const saveHistory = () => {
    const item: HistoryItem = {
      id: newId(),
      savedAt: new Date().toISOString(),
      docKey,
      patientName,
      values,
      style: settings.style,
      text,
    };
    setHistory((prev) => [item, ...prev].slice(0, HISTORY_LIMIT));
    setToast("履歴に保存しました。");
  };

  const openHistory = (item: HistoryItem) => {
    setDocKey(item.docKey);
    setValues(item.values);
    setSettings((prev) => ({ ...prev, style: item.style }));
    setOverride(item.text);
    setTab("draft");
  };

  const removeHistory = (item: HistoryItem) => {
    if (!window.confirm(`「${item.patientName || "氏名なし"}」の履歴を削除しますか？`)) return;
    setHistory((prev) => prev.filter((h) => h.id !== item.id));
  };

  const clearHistory = () => {
    if (!window.confirm("履歴をすべて削除しますか？この操作は取り消せません。")) return;
    setHistory([]);
  };

  const clearInputs = () => {
    if (!window.confirm("入力内容をすべて消しますか？（医療機関の情報は残ります）")) return;
    setValues({ docDate: todayIso() });
    setOverride(null);
  };

  const fillSample = () => {
    setValues((prev) => ({ ...prev, ...SAMPLE_PATIENT, ...SAMPLE_DOC[docKey] }));
    setOverride(null);
    setToast("サンプルを入力しました。");
  };

  const TABS: { key: Tab; label: string }[] = [
    { key: "input", label: "入力" },
    { key: "draft", label: "下書き" },
    { key: "history", label: "履歴" },
    { key: "clinic", label: "医療機関" },
  ];

  return (
    <>
      <div className="min-h-dvh bg-slate-100 text-slate-900 print:hidden">
        {/* ---------- ヘッダー ---------- */}
        <header className="sticky top-0 z-20 bg-slate-950 text-white">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold tracking-widest text-slate-400">CLINIC OPENING PROJECT</p>
              <p className="truncate text-sm font-black">ワンクリック文書ドラフト生成器</p>
            </div>
            <Link href="/" className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-xs font-bold">
              ← ホーム
            </Link>
          </div>
          <nav className="mx-auto grid max-w-2xl grid-cols-4 border-t border-white/10">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-current={tab === item.key ? "page" : undefined}
                onClick={() => {
                  setTab(item.key);
                  window.scrollTo({ top: 0 });
                }}
                className={`relative py-3 text-xs font-black ${
                  tab === item.key ? "border-b-2 border-emerald-400 text-white" : "text-slate-400"
                }`}
              >
                {item.label}
                {item.key === "draft" && built.missing.length > 0 && (
                  <span className="ml-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] text-slate-950">
                    {built.missing.length}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </header>

        <main className="mx-auto max-w-2xl space-y-4 px-4 pb-32 pt-4">
          {/* ================= 入力 ================= */}
          {tab === "input" && (
            <>
              <Card>
                <p className="text-xs font-bold text-slate-500">作る文書</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {DOCS.map((d) => (
                    <button
                      key={d.key}
                      type="button"
                      aria-pressed={docKey === d.key}
                      onClick={() => {
                        setDocKey(d.key);
                        setOverride(null);
                      }}
                      className={`rounded-2xl p-3 text-left ${
                        docKey === d.key ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-800"
                      } ${d.key === "referral" ? "col-span-2" : ""}`}
                    >
                      <span className="block text-sm font-black">{d.label}</span>
                      <span className="mt-0.5 block text-xs opacity-70">{d.desc}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={fillSample} className="rounded-full bg-slate-100 p-3 text-xs font-bold">
                    サンプルを入れてみる
                  </button>
                  <button
                    type="button"
                    onClick={clearInputs}
                    className="rounded-full p-3 text-xs font-bold text-red-600 ring-1 ring-red-200"
                  >
                    入力をクリア
                  </button>
                </div>
              </Card>

              <Card className="space-y-4">
                <h2 className="font-black">患者さん・作成日</h2>
                <div className="grid grid-cols-2 gap-3">
                  {PATIENT_FIELDS.map((def) => (
                    <div key={def.key} className={def.half ? "" : "col-span-2"}>
                      <FieldInput def={def} value={values[def.key] ?? ""} onChange={(v) => setField(def.key, v)} />
                    </div>
                  ))}
                </div>
                {values.birth && parseIso(values.birth) && (
                  <p className="text-xs text-slate-500">
                    {wareki(parseIso(values.birth) as Date)}生・満
                    {ageOf(parseIso(values.birth) as Date, parseIso(values.docDate ?? "") ?? new Date())}歳
                  </p>
                )}
              </Card>

              <Card className="space-y-4">
                <div>
                  <h2 className="font-black">{doc.label}の内容</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    箇条書きで入力してください。行頭の「・」「-」「1.」は自動で整えます。
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {doc.fields.map((def) => (
                    <div key={def.key} className={def.half ? "" : "col-span-2"}>
                      <FieldInput def={def} value={values[def.key] ?? ""} onChange={(v) => setField(def.key, v)} />
                    </div>
                  ))}
                </div>
                {docKey === "lifestyle" && num(g(values, "height")) > 0 && num(g(values, "weight")) > 0 && (
                  <p className="text-sm font-bold text-slate-600">
                    BMI：{calcBmi(num(g(values, "height")), num(g(values, "weight")))}（自動計算）
                  </p>
                )}
                {docKey === "nutrition" && num(g(values, "height")) > 0 && num(g(values, "weight")) > 0 && (
                  <p className="text-sm font-bold text-slate-600">
                    BMI：{calcBmi(num(g(values, "height")), num(g(values, "weight")))}（自動計算）
                  </p>
                )}
              </Card>

              <Card className="space-y-3">
                <h2 className="font-black">文体</h2>
                <div className="flex gap-2">
                  <Chip
                    active={settings.style === "prose"}
                    onClick={() => {
                      setSettings((p) => ({ ...p, style: "prose" }));
                      setOverride(null);
                    }}
                  >
                    文章形式
                  </Chip>
                  <Chip
                    active={settings.style === "bullets"}
                    onClick={() => {
                      setSettings((p) => ({ ...p, style: "bullets" }));
                      setOverride(null);
                    }}
                  >
                    箇条書きのまま
                  </Chip>
                </div>
                <p className="text-xs text-slate-500">
                  経過・目的などの文章欄に適用されます。文章形式では、各行を文として「。」でつなぎます。
                  検査値・処方・計画などは常に箇条書きです。
                </p>
              </Card>
            </>
          )}

          {/* ================= 下書き ================= */}
          {tab === "draft" && (
            <>
              {built.missing.length > 0 ? (
                <Card className="bg-amber-50 ring-amber-200">
                  <p className="font-black text-amber-900">未入力・要確認の項目（{built.missing.length}件）</p>
                  <ul className="mt-2 space-y-1 text-sm text-amber-900">
                    {built.missing.map((m) => (
                      <li key={m}>・{m}</li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-amber-800">
                    下書きには【要確認：…】と表示されます。入力タブで補うか、下書きを直接編集してください。
                  </p>
                </Card>
              ) : (
                <Card className="bg-emerald-50 ring-emerald-200">
                  <p className="text-sm font-bold text-emerald-800">必須項目はすべて入力されています。</p>
                </Card>
              )}

              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-black">{doc.label}</h2>
                  {override !== null && (
                    <button
                      type="button"
                      onClick={() => setOverride(null)}
                      className="shrink-0 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold"
                    >
                      入力から再生成
                    </button>
                  )}
                </div>
                <textarea
                  value={text}
                  onChange={(e) => setOverride(e.target.value)}
                  rows={Math.min(34, Math.max(16, text.split("\n").length + 2))}
                  aria-label="生成された下書き"
                  className="w-full rounded-xl bg-slate-50 p-4 text-sm leading-7"
                />
                <p className="text-xs text-slate-500">
                  ここで直接編集できます。入力タブで項目を変えると、再生成されて手直しは上書きされます。
                </p>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="w-full rounded-full bg-emerald-600 p-4 font-black text-white"
                >
                  下書きをコピー
                </button>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={handleDownload} className="rounded-full bg-slate-100 p-3 text-xs font-bold">
                    テキスト保存
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="rounded-full bg-slate-100 p-3 text-xs font-bold"
                  >
                    印刷
                  </button>
                  <button type="button" onClick={saveHistory} className="rounded-full bg-slate-100 p-3 text-xs font-bold">
                    履歴に保存
                  </button>
                </div>
              </Card>

              <p className="rounded-xl bg-white p-4 text-xs leading-6 text-slate-500 ring-1 ring-black/5">
                この下書きは、入力内容を定型フォーマットに整えたものです。内容の正確性は自動では確認されません。
                医師が必ず内容を確認・修正し、署名・押印のうえでご利用ください。入力内容は外部へ送信されません。
              </p>
            </>
          )}

          {/* ================= 履歴 ================= */}
          {tab === "history" && (
            <>
              <h1 className="text-2xl font-black">履歴</h1>
              <p className="text-xs text-slate-500">
                「履歴に保存」を押した下書きだけが、この端末のブラウザに保存されます（最大{HISTORY_LIMIT}件）。
                患者さんの情報を含むため、共有のパソコンでは使わないでください。
              </p>
              {history.length === 0 ? (
                <Empty>保存した下書きはまだありません。</Empty>
              ) : (
                <>
                  {history.map((item) => {
                    const d = DOCS.find((x) => x.key === item.docKey);
                    return (
                      <Card key={item.id} className="space-y-3">
                        <div>
                          <p className="break-words font-black">{item.patientName || "氏名なし"}</p>
                          <p className="text-xs text-slate-500">
                            {d?.label}・{new Date(item.savedAt).toLocaleString("ja-JP")}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => openHistory(item)}
                            className="flex-1 rounded-full bg-slate-900 p-3 text-sm font-bold text-white"
                          >
                            開く
                          </button>
                          <button
                            type="button"
                            onClick={() => removeHistory(item)}
                            className="flex-1 rounded-full bg-slate-100 p-3 text-sm font-bold text-red-600"
                          >
                            削除
                          </button>
                        </div>
                      </Card>
                    );
                  })}
                  <button
                    type="button"
                    onClick={clearHistory}
                    className="w-full rounded-full p-3 text-sm font-bold text-red-600 ring-1 ring-red-200"
                  >
                    履歴をすべて削除
                  </button>
                </>
              )}
            </>
          )}

          {/* ================= 医療機関 ================= */}
          {tab === "clinic" && (
            <>
              <h1 className="text-2xl font-black">医療機関の情報</h1>
              <Card className="space-y-4">
                <p className="text-xs text-slate-500">
                  すべての文書の差出人欄に使われます。この端末のブラウザに保存されます。
                </p>
                {(
                  [
                    ["name", "医療機関名", "例：○○クリニック"],
                    ["dept", "診療科", "例：心療内科・統合医療"],
                    ["doctor", "医師名", "例：山田 太郎"],
                    ["address", "住所", "例：愛知県名古屋市中区栄○-○-○"],
                    ["tel", "電話番号", "例：052-000-0000"],
                    ["fax", "FAX番号", "例：052-000-0001"],
                  ] as [keyof Clinic, string, string][]
                ).map(([key, label, placeholder]) => (
                  <label key={key} className="block text-sm font-bold">
                    {label}
                    <input
                      value={settings.clinic[key]}
                      onChange={(e) => {
                        updateClinic({ [key]: e.target.value });
                        setOverride(null);
                      }}
                      placeholder={placeholder}
                      className={`mt-2 ${FIELD}`}
                    />
                  </label>
                ))}
              </Card>
            </>
          )}
        </main>

        {/* ---------- 入力タブの操作バー ---------- */}
        {tab === "input" && (
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto grid max-w-2xl grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setTab("draft");
                  window.scrollTo({ top: 0 });
                }}
                className="rounded-full bg-slate-900 p-4 font-black text-white"
              >
                下書きを見る
                {built.missing.length > 0 && (
                  <span className="ml-2 rounded-full bg-amber-400 px-2 py-0.5 text-xs text-slate-950">
                    要確認 {built.missing.length}
                  </span>
                )}
              </button>
              <button type="button" onClick={handleCopy} className="rounded-full bg-emerald-600 p-4 font-black text-white">
                そのままコピー
              </button>
            </div>
          </div>
        )}

        {toast && (
          <div
            role="status"
            className="pointer-events-none fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-2xl bg-slate-900 px-5 py-3 text-center text-sm font-bold text-white shadow-xl"
          >
            {toast}
          </div>
        )}
      </div>

      {/* ---------- 印刷用（画面には表示されません） ---------- */}
      <div className="hidden whitespace-pre-wrap p-10 text-[12pt] leading-8 text-black print:block">{text}</div>
    </>
  );
}