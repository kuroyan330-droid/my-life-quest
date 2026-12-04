"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";

/* =========================================================
   型定義
========================================================= */

type Category = "基本診療" | "東洋医学" | "栄養・生活習慣" | "検査" | "こころ・睡眠" | "からだのケア";

type Faq = {
  q: string;
  a: string;
};

type Menu = {
  id: string;
  name: string;
  category: Category;
  insurance: boolean; // true: 保険診療 / false: 自費
  fee: number; // 1回あたりの目安料金（円）
  timesPerYear: number; // 標準的な年間回数
  description: string;
  symptoms: string[]; // 関連する症状キー
  lifestyles: string[]; // 関連する生活習慣キー
  talk: string; // スタッフ向け：伝え方のポイント
  faq: Faq[]; // よくある質問
};

type Style = "insurance" | "mixed" | "self";
type Budget = 5000 | 15000 | 30000 | 0; // 0 = 上限なし

type Answers = {
  symptoms: string[];
  lifestyles: string[];
  style: Style;
  maxVisits: 1 | 3 | 4; // 月あたりの通院回数の上限
  budget: Budget;
};

type PlanItem = {
  menu: Menu;
  fee: number;
  times: number; // 実際に想定する年間回数（通院頻度の希望を反映）
  monthly: number;
  reasons: string[];
};

type Plan = {
  items: PlanItem[];
  skipped: PlanItem[];
  monthlyInsurance: number;
  monthlySelf: number;
  monthlyTotal: number;
  direction: string;
  visitsPerMonth: number;
};

/* =========================================================
   定数・メニューデータ（料金はサンプル。「料金設定」で変更できます）
========================================================= */

const PRICE_KEY = "myLifeQuest_guide_prices";

const SYMPTOMS: { key: string; label: string }[] = [
  { key: "fatigue", label: "疲れ・だるさ" },
  { key: "sleep", label: "睡眠の悩み" },
  { key: "cold", label: "冷え・むくみ" },
  { key: "pain", label: "肩こり・腰痛など慢性的な痛み" },
  { key: "gut", label: "胃腸の不調" },
  { key: "skin", label: "肌・髪のコンディション" },
  { key: "mood", label: "気分の落ち込み・ストレス" },
  { key: "lifestyle", label: "血圧・血糖・コレステロールが気になる" },
  { key: "hormone", label: "更年期・ホルモンバランス" },
  { key: "immune", label: "風邪をひきやすい" },
  { key: "weight", label: "体重・体型の管理" },
];

const LIFESTYLES: { key: string; label: string }[] = [
  { key: "sleepShort", label: "睡眠時間が短い・不規則" },
  { key: "sedentary", label: "運動する習慣がない" },
  { key: "diet", label: "食事が偏りがち" },
  { key: "eatout", label: "外食・コンビニが多い" },
  { key: "alcohol", label: "お酒をよく飲む" },
  { key: "smoking", label: "喫煙している" },
  { key: "stress", label: "強いストレスがある" },
  { key: "desk", label: "長時間のデスクワーク" },
];

const STYLES: { key: Style; label: string; note: string }[] = [
  { key: "insurance", label: "保険診療を中心に", note: "自費は必要最小限にとどめたい" },
  { key: "mixed", label: "保険＋少し自費", note: "気になる部分だけ自費も取り入れたい" },
  { key: "self", label: "自費も積極的に", note: "栄養・カウンセリングなども組み合わせたい" },
];

const VISITS: { key: 1 | 3 | 4; label: string }[] = [
  { key: 1, label: "月1回まで" },
  { key: 3, label: "月2〜3回" },
  { key: 4, label: "週1回ペース" },
];

const BUDGETS: { key: Budget; label: string }[] = [
  { key: 5000, label: "月5,000円まで" },
  { key: 15000, label: "月15,000円まで" },
  { key: 30000, label: "月30,000円まで" },
  { key: 0, label: "上限なし・相談したい" },
];

const MENUS: Menu[] = [
  {
    id: "base",
    name: "保険診療（診察・基本検査）",
    category: "基本診療",
    insurance: true,
    fee: 3000,
    timesPerYear: 12,
    description: "問診・診察・基本的な検査で、今の状態を確認します。すべての方針の土台になります。",
    symptoms: [],
    lifestyles: [],
    talk: "「まず保険診療で体の状態を確認し、そのうえで必要なものを一緒に選びます」と伝えると安心されやすいです。自費ありきの印象を避けます。",
    faq: [
      {
        q: "自費メニューを受けないと診てもらえませんか？",
        a: "いいえ。保険診療だけで通院していただくこともできます。自費メニューは、ご希望があるときに選べる追加の選択肢です。",
      },
      {
        q: "費用はどのくらいかかりますか？",
        a: "ここに表示している金額は3割負担を想定した目安です。検査の内容などによって変わるため、実際の金額は診察時にご案内します。",
      },
    ],
  },
  {
    id: "kampo_ins",
    name: "漢方（保険診療）",
    category: "東洋医学",
    insurance: true,
    fee: 2500,
    timesPerYear: 12,
    description: "体質や症状に合わせた漢方薬を、保険診療の範囲で処方します。",
    symptoms: ["fatigue", "cold", "gut", "hormone", "immune", "mood", "sleep", "pain"],
    lifestyles: [],
    talk: "「体質に合わせて調整していく」点を説明します。効果の保証はせず、経過を見ながら見直す姿勢を伝えます。",
    faq: [
      {
        q: "どのくらい続ければ変化が分かりますか？",
        a: "体質や症状によって個人差があります。多くの場合、数週間から数か月ほど様子を見ながら、薬の内容を調整していきます。",
      },
      {
        q: "今飲んでいる薬と一緒に使えますか？",
        a: "併用できる場合が多いですが、組み合わせによっては注意が必要です。必ず診察時に、服用中のお薬をお伝えください。",
      },
    ],
  },
  {
    id: "counsel_nutrition",
    name: "栄養・生活習慣カウンセリング（30分）",
    category: "栄養・生活習慣",
    insurance: false,
    fee: 6600,
    timesPerYear: 6,
    description: "食事・睡眠・運動の状況を一緒に整理し、無理なく続けられる改善案を立てます。",
    symptoms: ["fatigue", "weight", "lifestyle", "gut", "skin"],
    lifestyles: ["diet", "eatout", "alcohol", "sedentary"],
    talk: "「何を食べてはいけない」ではなく「続けられる形に整える」ことが目的だと伝えます。診察時間とは別枠で、じっくり話せる点が価値です。",
    faq: [
      {
        q: "食事制限を厳しく言われますか？",
        a: "厳しい制限が目的ではありません。今の生活を伺ったうえで、続けられる範囲の工夫を一緒に考えます。",
      },
      {
        q: "診察とは何が違いますか？",
        a: "診察は病状の確認や治療が中心です。カウンセリングは、診察とは別の時間を取り、生活全体をじっくり整理する場です。",
      },
    ],
  },
  {
    id: "blood_detail",
    name: "詳細血液検査（栄養・ホルモン）",
    category: "検査",
    insurance: false,
    fee: 16500,
    timesPerYear: 2,
    description: "通常の健診より幅広い項目を調べ、栄養状態やホルモンバランスの傾向を把握します。",
    symptoms: ["fatigue", "hormone", "skin", "immune", "mood", "lifestyle"],
    lifestyles: ["diet"],
    talk: "「数値の根拠を見ながら方針を決められる」点がメリットです。検査結果は診断を確定するものではなく、参考情報だと必ず添えます。",
    faq: [
      {
        q: "健康診断とは何が違いますか？",
        a: "健康診断より幅広い項目を調べる検査です。栄養やホルモンバランスの傾向を、今後の方針を考える参考にします。",
      },
      {
        q: "この検査で病気が診断されますか？",
        a: "この検査だけで診断が確定するわけではありません。結果は参考情報として、必要に応じて追加の検査や診察につなげます。",
      },
    ],
  },
  {
    id: "supplement",
    name: "栄養療法（サプリメント）",
    category: "栄養・生活習慣",
    insurance: false,
    fee: 8000,
    timesPerYear: 12,
    description: "食事で不足しやすい栄養を、検査結果や状態に合わせて補います。",
    symptoms: ["fatigue", "skin", "immune", "gut", "hormone"],
    lifestyles: ["diet", "eatout"],
    talk: "食事の見直しが基本で、サプリは補助という位置づけを伝えます。「飲めば治る」といった表現は避けます。",
    faq: [
      {
        q: "サプリだけで体調は良くなりますか？",
        a: "サプリメントはあくまで補助です。食事や睡眠などの生活の土台を整えることが基本になります。",
      },
      {
        q: "ずっと続けないといけませんか？",
        a: "必要な期間は人によって違います。定期的に状態を確認し、続ける・減らす・やめるを一緒に決めます。",
      },
    ],
  },
  {
    id: "iv_vitamin",
    name: "高濃度ビタミン点滴",
    category: "栄養・生活習慣",
    insurance: false,
    fee: 11000,
    timesPerYear: 12,
    description: "ビタミン類を点滴で補給します。体調の波に合わせて回数を調整できます。",
    symptoms: ["fatigue", "immune", "skin"],
    lifestyles: ["sleepShort", "stress", "alcohol"],
    talk: "内容・所要時間・費用・個人差があることを具体的に説明します。「疲れが取れる」と断定せず、「サポートする目的」と伝えます。",
    faq: [
      {
        q: "どのくらい時間がかかりますか？",
        a: "点滴の内容によって異なります。受付から終了まで、おおむね1時間前後を目安にご案内します。",
      },
      {
        q: "受けられない場合はありますか？",
        a: "持病やお薬、体調によっては受けられない場合があります。事前の問診と診察で、医師が確認してから行います。",
      },
    ],
  },
  {
    id: "acupuncture",
    name: "鍼灸（東洋医学的アプローチ）",
    category: "東洋医学",
    insurance: false,
    fee: 5500,
    timesPerYear: 24,
    description: "ツボへの刺激で、体のこわばりや冷えなどのコンディション調整をサポートします。",
    symptoms: ["pain", "cold", "sleep", "fatigue", "hormone", "mood"],
    lifestyles: ["sedentary", "desk"],
    talk: "「薬が苦手な方の選択肢にもなる」点を伝えます。通院頻度が高めなので、続けられるペースを一緒に決めます。",
    faq: [
      {
        q: "針は痛くありませんか？",
        a: "とても細い針を使います。感じ方には個人差がありますが、チクッとする程度の方が多いです。不安な場合は事前にお伝えください。",
      },
      {
        q: "どのくらいの頻度で通えばよいですか？",
        a: "症状やご予定によって異なります。続けやすいペースを、お話を伺いながら一緒に決めます。",
      },
    ],
  },
  {
    id: "psycho",
    name: "心理カウンセリング（50分）",
    category: "こころ・睡眠",
    insurance: false,
    fee: 8800,
    timesPerYear: 12,
    description: "気持ちや考え方の整理を、専門スタッフと一緒に行います。",
    symptoms: ["mood", "sleep"],
    lifestyles: ["stress"],
    talk: "「弱いから受けるものではない」ことを丁寧に伝えます。強い症状がある場合は、医師の診察を優先するよう案内します。",
    faq: [
      {
        q: "話した内容は誰かに知られますか？",
        a: "ご本人の同意なく、お話の内容を外部に伝えることはありません。院内での共有範囲が必要な場合は、事前にご説明します。",
      },
      {
        q: "うまく話せるか不安です。",
        a: "上手に話す必要はありません。話したいことが整理できていなくても、一緒に少しずつ言葉にしていきます。",
      },
    ],
  },
  {
    id: "sleep_prog",
    name: "睡眠改善プログラム",
    category: "こころ・睡眠",
    insurance: false,
    fee: 5500,
    timesPerYear: 6,
    description: "睡眠の記録をもとに、生活リズムや寝る前の習慣を見直します。",
    symptoms: ["sleep", "fatigue", "mood"],
    lifestyles: ["sleepShort", "stress", "desk", "alcohol"],
    talk: "「睡眠薬に頼らない選択肢」として紹介できますが、必要な場合は医師が薬も検討することも伝えます。",
    faq: [
      {
        q: "睡眠薬は使わないのですか？",
        a: "まずは生活リズムや習慣の見直しから始めます。必要と判断した場合は、医師が薬の使用も一緒に検討します。",
      },
      {
        q: "睡眠の記録は毎日つけるのですか？",
        a: "最初の数週間は、できる範囲で記録をお願いすることがあります。負担にならない方法をご相談しながら決めます。",
      },
    ],
  },
  {
    id: "exercise",
    name: "運動・姿勢の指導",
    category: "からだのケア",
    insurance: false,
    fee: 7700,
    timesPerYear: 12,
    description: "体の状態に合わせた運動や姿勢の使い方を、無理のない範囲で指導します。",
    symptoms: ["weight", "pain", "lifestyle", "cold"],
    lifestyles: ["sedentary", "desk"],
    talk: "「頑張るトレーニング」ではなく「日常で続く動き方」を目指すと伝えると、運動が苦手な方にも受け入れられやすいです。",
    faq: [
      {
        q: "運動が苦手でも大丈夫ですか？",
        a: "大丈夫です。きついトレーニングではなく、日常生活で続けられる動き方から始めます。",
      },
      {
        q: "痛みがあっても受けられますか？",
        a: "痛みの原因によっては、先に診察が必要です。医師が状態を確認したうえで、無理のない内容をご案内します。",
      },
    ],
  },
  {
    id: "kampo_self",
    name: "漢方（自費・オーダーメイド）",
    category: "東洋医学",
    insurance: false,
    fee: 8000,
    timesPerYear: 12,
    description: "保険診療の範囲にとらわれず、体質に合わせて処方を細かく調整します。",
    symptoms: ["cold", "hormone", "gut", "fatigue", "skin"],
    lifestyles: [],
    talk: "保険の漢方との違い（選択肢の広さ・調整の細かさ）を比較して説明します。まず保険で十分かどうかも一緒に確認します。",
    faq: [
      {
        q: "保険の漢方とは何が違いますか？",
        a: "保険診療では使える処方に決まりがありますが、自費では選択肢が広がり、細かな調整ができる場合があります。",
      },
      {
        q: "まず保険の漢方から始めてもよいですか？",
        a: "もちろんです。保険の漢方で十分な場合も多いため、状態を見ながら必要に応じて検討できます。",
      },
    ],
  },
  {
    id: "checkup",
    name: "生活習慣病 予防ドック",
    category: "検査",
    insurance: false,
    fee: 22000,
    timesPerYear: 1,
    description: "血管・血糖・脂質などをまとめて確認し、将来のリスクを見える化します。",
    symptoms: ["lifestyle", "weight"],
    lifestyles: ["smoking", "alcohol", "eatout"],
    talk: "「今困っていなくても、将来のために現状を知る」位置づけです。不安をあおらず、結果をもとに生活を整える流れを伝えます。",
    faq: [
      {
        q: "健康診断を受けていれば不要ですか？",
        a: "健康診断で足りる方も多くいらっしゃいます。調べたい項目や不安に応じて、必要かどうかを一緒に考えます。",
      },
      {
        q: "結果が悪かったらどうなりますか？",
        a: "結果をもとに、生活の見直しや追加の検査・治療の必要性を医師が説明します。不安なまま放置されることがないようにします。",
      },
    ],
  },
];

const DEFAULT_ANSWERS: Answers = {
  symptoms: [],
  lifestyles: [],
  style: "mixed",
  maxVisits: 1,
  budget: 15000,
};

const STEP_TITLES = ["気になること", "生活習慣", "希望スタイル", "診断結果"];

const NOTICE_TEXT =
  "この結果は診断ではなく、方向性と費用感を知るための目安です。実際の治療内容・料金は、診察のうえ医師と相談して決めます。効果には個人差があります。";

/* =========================================================
   計算
========================================================= */

function yen(value: number) {
  return `¥${Math.round(value).toLocaleString("ja-JP")}`;
}

function freqLabel(times: number) {
  return times >= 12 ? `月${Math.round(times / 12)}回` : `年${times}回`;
}

function labelOf(list: { key: string; label: string }[], key: string) {
  return list.find((item) => item.key === key)?.label ?? key;
}

function buildPlan(answers: Answers, prices: Record<string, number>): Plan {
  const toItem = (menu: Menu, reasons: string[]): PlanItem => {
    const fee = prices[menu.id] ?? menu.fee;
    const times = Math.min(menu.timesPerYear, answers.maxVisits * 12);
    return { menu, fee, times, monthly: (fee * times) / 12, reasons };
  };

  const scored = MENUS.filter((m) => m.id !== "base")
    .map((menu) => {
      const matchedSymptoms = menu.symptoms.filter((s) => answers.symptoms.includes(s));
      const matchedLifestyles = menu.lifestyles.filter((l) => answers.lifestyles.includes(l));
      const reasons = [
        ...matchedSymptoms.map((s) => `気になること：${labelOf(SYMPTOMS, s)}`),
        ...matchedLifestyles.map((l) => `生活習慣：${labelOf(LIFESTYLES, l)}`),
      ];
      return {
        menu,
        reasons,
        score: matchedSymptoms.length * 3 + matchedLifestyles.length,
      };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const items: PlanItem[] = [toItem(MENUS[0], ["すべての方針の土台として、まず状態を確認します"])];

  // 保険診療のメニュー（自費の上限・予算には含めない）
  scored
    .filter((x) => x.menu.insurance)
    .forEach((x) => items.push(toItem(x.menu, x.reasons)));

  // 自費メニュー：希望スタイルの件数上限と月額予算の範囲で選ぶ
  const maxSelf = answers.style === "insurance" ? 1 : answers.style === "mixed" ? 3 : 5;
  const budget = answers.budget === 0 ? Infinity : answers.budget;
  const skipped: PlanItem[] = [];
  let selfCount = 0;
  let selfMonthly = 0;

  scored
    .filter((x) => !x.menu.insurance)
    .forEach((x) => {
      const item = toItem(x.menu, x.reasons);
      if (selfCount < maxSelf && selfMonthly + item.monthly <= budget) {
        items.push(item);
        selfCount += 1;
        selfMonthly += item.monthly;
      } else {
        skipped.push(item);
      }
    });

  const monthlyInsurance = items.filter((i) => i.menu.insurance).reduce((t, i) => t + i.monthly, 0);
  const monthlySelf = items.filter((i) => !i.menu.insurance).reduce((t, i) => t + i.monthly, 0);

  const categories = Array.from(
    new Set(items.filter((i) => i.menu.category !== "基本診療").map((i) => i.menu.category))
  );
  const styleText =
    answers.style === "insurance"
      ? "保険診療を中心に、"
      : answers.style === "mixed"
        ? "保険診療を土台に、"
        : "保険診療と自費メニューを組み合わせて、";
  const direction =
    categories.length === 0
      ? "まずは保険診療での診察・検査で、今の状態を確認する方向性です。"
      : `${styleText}${categories.join("・")}を取り入れていく方向性です。`;

  const maxTimes = Math.max(...items.map((i) => i.times));
  const visitsPerMonth = Math.max(1, Math.ceil(maxTimes / 12));

  return {
    items,
    skipped,
    monthlyInsurance,
    monthlySelf,
    monthlyTotal: monthlyInsurance + monthlySelf,
    direction,
    visitsPerMonth,
  };
}

function buildSummaryText(answers: Answers, plan: Plan) {
  const lines: string[] = [];
  lines.push("【統合医療・自費メニュー 診断結果（目安）】");
  lines.push(`気になること：${answers.symptoms.map((s) => labelOf(SYMPTOMS, s)).join("、") || "なし"}`);
  lines.push(`生活習慣：${answers.lifestyles.map((l) => labelOf(LIFESTYLES, l)).join("、") || "なし"}`);
  lines.push(
    `希望：${STYLES.find((s) => s.key === answers.style)?.label}／${
      VISITS.find((v) => v.key === answers.maxVisits)?.label
    }／${BUDGETS.find((b) => b.key === answers.budget)?.label}`
  );
  lines.push("");
  lines.push(`方向性：${plan.direction}`);
  lines.push("");
  lines.push("■ メニュー案");
  plan.items.forEach((item) => {
    lines.push(
      `・${item.menu.name}（${item.menu.insurance ? "保険" : "自費"}）${yen(item.fee)}／回、${freqLabel(
        item.times
      )}　→ 月あたり約${yen(item.monthly)}`
    );
  });
  lines.push("");
  lines.push(
    `月額の目安：保険 約${yen(plan.monthlyInsurance)} ＋ 自費 約${yen(plan.monthlySelf)} ＝ 約${yen(plan.monthlyTotal)}`
  );
  lines.push(`3か月の目安：約${yen(plan.monthlyTotal * 3)}／1年の目安：約${yen(plan.monthlyTotal * 12)}`);
  lines.push("");
  lines.push(
    "※ 診断ではなく、方向性と費用感を知るための目安です。実際の内容・料金は診察のうえ医師と相談して決めます。効果には個人差があります。"
  );
  return lines.join("\n");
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

function Chip({
  selected,
  onClick,
  children,
  note,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  note?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`w-full rounded-2xl p-4 text-left text-sm font-bold transition-colors ${
        selected
          ? "bg-emerald-600 text-white"
          : "bg-white text-slate-900 ring-1 ring-black/10 active:bg-slate-100"
      }`}
    >
      {children}
      {note && (
        <span className={`mt-1 block text-xs font-normal ${selected ? "text-emerald-50" : "text-slate-500"}`}>
          {note}
        </span>
      )}
    </button>
  );
}

function StepBar({ step }: { step: number }) {
  return (
    <ol className="flex gap-1.5 print:hidden" aria-label="進行状況">
      {STEP_TITLES.map((title, index) => (
        <li key={title} className="flex-1">
          <div className={`h-1.5 rounded-full ${index <= step ? "bg-emerald-500" : "bg-slate-300"}`} />
          <p
            className={`mt-1 text-[11px] font-bold ${
              index === step ? "text-slate-900" : "text-slate-400"
            }`}
          >
            {title}
          </p>
        </li>
      ))}
    </ol>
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
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 print:hidden" onClick={onClose}>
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
   説明スライド（患者さんに見せる全画面表示）
========================================================= */

type Slide = {
  label: string;
  content: ReactNode;
};

function SlideShow({
  answers,
  plan,
  onClose,
}: {
  answers: Answers;
  plan: Plan;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);

  const others = plan.items.filter((i) => i.menu.id !== "base");

  const slides: Slide[] = [
    {
      label: "方向性",
      content: (
        <>
          <p className="text-sm font-bold text-emerald-400">想定されるアプローチの方向性</p>
          <p className="mt-4 text-2xl font-black leading-snug sm:text-3xl">{plan.direction}</p>
          <div className="mt-6 flex flex-wrap gap-2">
            {answers.symptoms.map((s) => (
              <span key={s} className="rounded-full bg-white/10 px-4 py-2 text-sm font-bold">
                {labelOf(SYMPTOMS, s)}
              </span>
            ))}
          </div>
        </>
      ),
    },
    ...plan.items.map((item) => ({
      label: item.menu.name,
      content: (
        <>
          <div className="flex flex-wrap gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                item.menu.insurance ? "bg-sky-200 text-sky-900" : "bg-amber-200 text-amber-900"
              }`}
            >
              {item.menu.insurance ? "保険診療" : "自費"}
            </span>
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold">{item.menu.category}</span>
          </div>
          <p className="mt-4 break-words text-2xl font-black leading-snug sm:text-3xl">{item.menu.name}</p>
          <p className="mt-3 break-words text-base leading-relaxed text-slate-300">{item.menu.description}</p>
          <div className="mt-6 grid grid-cols-3 gap-3 rounded-2xl bg-white/10 p-4 text-center">
            <div>
              <p className="text-xs text-slate-400">1回あたり</p>
              <p className="mt-1 text-lg font-black">{yen(item.fee)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">頻度</p>
              <p className="mt-1 text-lg font-black">{freqLabel(item.times)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">月あたり</p>
              <p className="mt-1 text-lg font-black">{yen(item.monthly)}</p>
            </div>
          </div>
          {item.reasons.length > 0 && (
            <ul className="mt-4 space-y-1">
              {item.reasons.map((reason) => (
                <li key={reason} className="text-sm text-slate-400">
                  ・{reason}
                </li>
              ))}
            </ul>
          )}
        </>
      ),
    })),
    {
      label: "費用の目安",
      content: (
        <>
          <p className="text-sm font-bold text-emerald-400">月あたりの費用の目安</p>
          <p className="mt-2 text-5xl font-black sm:text-6xl">{yen(plan.monthlyTotal)}</p>
          <div className="mt-6 grid grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white/10 p-4">
              <p className="text-xs text-slate-400">保険診療</p>
              <p className="mt-1 text-xl font-black text-sky-300">{yen(plan.monthlyInsurance)}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4">
              <p className="text-xs text-slate-400">自費</p>
              <p className="mt-1 text-xl font-black text-amber-300">{yen(plan.monthlySelf)}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4">
              <p className="text-xs text-slate-400">3か月の目安</p>
              <p className="mt-1 text-xl font-black">{yen(plan.monthlyTotal * 3)}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4">
              <p className="text-xs text-slate-400">1年の目安</p>
              <p className="mt-1 text-xl font-black">{yen(plan.monthlyTotal * 12)}</p>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-400">
            保険診療は3割負担を想定した目安です。実際の金額は診察内容によって変わります。
          </p>
        </>
      ),
    },
    {
      label: "通院イメージ",
      content: (
        <>
          <p className="text-sm font-bold text-emerald-400">通院のイメージ</p>
          <p className="mt-2 text-lg font-black">月{plan.visitsPerMonth}回程度が目安です</p>
          <ol className="mt-5 space-y-5">
            <li className="border-l-2 border-emerald-500 pl-4">
              <p className="text-xs font-bold text-emerald-400">初回</p>
              <p className="mt-1 text-base">問診・診察と基本検査から始めます。</p>
            </li>
            <li className="border-l-2 border-emerald-500 pl-4">
              <p className="text-xs font-bold text-emerald-400">1〜3か月目</p>
              <ul className="mt-1 space-y-1 text-base">
                {others.map((i) => (
                  <li key={i.menu.id} className="break-words">
                    ・{i.menu.name}（{freqLabel(i.times)}）
                  </li>
                ))}
                <li>・保険診療での経過確認（月1回程度）</li>
              </ul>
            </li>
            <li className="border-l-2 border-emerald-500 pl-4">
              <p className="text-xs font-bold text-emerald-400">3か月後</p>
              <p className="mt-1 text-base">変化を振り返り、続けるもの・減らすものを一緒に決めます。</p>
            </li>
          </ol>
        </>
      ),
    },
    {
      label: "ご案内",
      content: (
        <>
          <p className="text-sm font-bold text-emerald-400">ご案内</p>
          <p className="mt-4 text-lg leading-relaxed">{NOTICE_TEXT}</p>
          <ul className="mt-6 space-y-3 text-base text-slate-300">
            <li>・メニューを受けるかどうかは、ご自身で決められます。</li>
            <li>・その場で決める必要はありません。</li>
            <li>・疑問や不安は、いつでもスタッフにお尋ねください。</li>
          </ul>
        </>
      ),
    },
  ];

  const last = slides.length - 1;
  const goPrev = () => setIndex((v) => Math.max(0, v - 1));
  const goNext = () => setIndex((v) => Math.min(last, v + 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIndex((v) => Math.min(last, v + 1));
      else if (e.key === "ArrowLeft") setIndex((v) => Math.max(0, v - 1));
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="説明スライド"
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-white print:hidden"
    >
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <p className="min-w-0 truncate text-xs font-bold text-slate-400">
          {index + 1} / {slides.length}　{slides[index].label}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-sm font-bold"
        >
          閉じる
        </button>
      </div>

      <div className="mx-auto h-1 w-full max-w-2xl px-5">
        <div className="h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${((index + 1) / slides.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center overflow-y-auto px-6 py-6">
        <div key={index}>{slides[index].content}</div>
      </div>

      <div className="mx-auto flex w-full max-w-2xl gap-3 px-5 pb-6 pt-2">
        <button
          type="button"
          onClick={goPrev}
          disabled={index === 0}
          className="w-1/3 rounded-full bg-white/10 p-4 font-bold disabled:opacity-30"
        >
          前へ
        </button>
        {index < last ? (
          <button
            type="button"
            onClick={goNext}
            className="flex-1 rounded-full bg-emerald-500 p-4 font-black text-slate-950"
          >
            次へ
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-full bg-emerald-500 p-4 font-black text-slate-950"
          >
            終了する
          </button>
        )}
      </div>
    </div>
  );
}

/* =========================================================
   メイン画面
========================================================= */

export default function GuidePage() {
  const [answers, setAnswers] = useState<Answers>(DEFAULT_ANSWERS);
  const [step, setStep] = useState(0);
  const [staffMode, setStaffMode] = useState(false);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [pricesLoaded, setPricesLoaded] = useState(false);
  const [showPrices, setShowPrices] = useState(false);
  const [showSlides, setShowSlides] = useState(false);
  const [toast, setToast] = useState("");

  /* ---------- 料金設定の読み込み・保存 ---------- */
  useEffect(() => {
    try {
      const saved = localStorage.getItem(PRICE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, unknown>;
        const clean: Record<string, number> = {};
        Object.entries(parsed).forEach(([key, value]) => {
          if (typeof value === "number" && Number.isFinite(value) && value >= 0) clean[key] = value;
        });
        setPrices(clean);
      }
    } catch (error) {
      console.error("料金設定の読み込みに失敗しました", error);
    }
    setPricesLoaded(true);
  }, []);

  useEffect(() => {
    if (!pricesLoaded) return;
    try {
      localStorage.setItem(PRICE_KEY, JSON.stringify(prices));
    } catch (error) {
      console.error("料金設定の保存に失敗しました", error);
    }
  }, [prices, pricesLoaded]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /* ---------- 操作 ---------- */
  const toggle = (field: "symptoms" | "lifestyles", key: string) => {
    setAnswers((prev) => ({
      ...prev,
      [field]: prev[field].includes(key) ? prev[field].filter((k) => k !== key) : [...prev[field], key],
    }));
  };

  const goTo = (next: number) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const restart = () => {
    setAnswers(DEFAULT_ANSWERS);
    setShowSlides(false);
    goTo(0);
  };

  const plan = step === 3 ? buildPlan(answers, prices) : null;

  const copySummary = async () => {
    if (!plan) return;
    const text = buildSummaryText(answers, plan);
    try {
      await navigator.clipboard.writeText(text);
      setToast("説明用テキストをコピーしました。");
    } catch {
      window.alert(text);
    }
  };

  const setPrice = (id: string, value: string) => {
    const number = Math.max(0, Math.floor(Number(value) || 0));
    setPrices((prev) => ({ ...prev, [id]: number }));
  };

  /* ---------- 画面 ---------- */
  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-20 bg-slate-950 text-white print:static">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-3">
          <div>
            <p className="text-[10px] font-bold tracking-widest text-slate-400">INTEGRATIVE MEDICINE GUIDE</p>
            <p className="text-sm font-black">統合医療・自費メニュー ガイド</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={staffMode}
            onClick={() => setStaffMode((v) => !v)}
            className={`rounded-full px-4 py-2 text-xs font-black print:hidden ${
              staffMode ? "bg-amber-400 text-slate-950" : "bg-white/10 text-white"
            }`}
          >
            {staffMode ? "スタッフモード ON" : "スタッフモード"}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-4 px-4 pb-16 pt-4">
        <div className="flex items-center justify-between print:hidden">
          <Link href="/" className="text-sm font-bold text-slate-500 underline">
            ← ホームへ
          </Link>
          {staffMode && (
            <button
              type="button"
              onClick={() => setShowPrices(true)}
              className="rounded-full bg-white px-4 py-2 text-xs font-bold ring-1 ring-black/10"
            >
              料金設定
            </button>
          )}
        </div>

        <StepBar step={step} />

        {/* ---------- STEP 1：気になること ---------- */}
        {step === 0 && (
          <>
            <div>
              <h1 className="text-2xl font-black">気になることを選んでください</h1>
              <p className="mt-1 text-sm text-slate-500">いくつでも選べます（1つ以上）。</p>
            </div>
            <div className="space-y-2">
              {SYMPTOMS.map((item) => (
                <Chip
                  key={item.key}
                  selected={answers.symptoms.includes(item.key)}
                  onClick={() => toggle("symptoms", item.key)}
                >
                  {item.label}
                </Chip>
              ))}
            </div>
            <button
              type="button"
              disabled={answers.symptoms.length === 0}
              onClick={() => goTo(1)}
              className="w-full rounded-full bg-slate-900 p-4 font-black text-white disabled:bg-slate-300"
            >
              {answers.symptoms.length === 0 ? "1つ以上選んでください" : `次へ（${answers.symptoms.length}件選択中）`}
            </button>
          </>
        )}

        {/* ---------- STEP 2：生活習慣 ---------- */}
        {step === 1 && (
          <>
            <div>
              <h1 className="text-2xl font-black">当てはまる生活習慣は？</h1>
              <p className="mt-1 text-sm text-slate-500">いくつでも選べます。なければそのまま進めます。</p>
            </div>
            <div className="space-y-2">
              {LIFESTYLES.map((item) => (
                <Chip
                  key={item.key}
                  selected={answers.lifestyles.includes(item.key)}
                  onClick={() => toggle("lifestyles", item.key)}
                >
                  {item.label}
                </Chip>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => goTo(0)}
                className="w-1/3 rounded-full bg-white p-4 font-bold ring-1 ring-black/10"
              >
                戻る
              </button>
              <button
                type="button"
                onClick={() => goTo(2)}
                className="flex-1 rounded-full bg-slate-900 p-4 font-black text-white"
              >
                次へ
              </button>
            </div>
          </>
        )}

        {/* ---------- STEP 3：希望スタイル ---------- */}
        {step === 2 && (
          <>
            <h1 className="text-2xl font-black">希望するスタイルは？</h1>

            <div className="space-y-2">
              <h2 className="text-sm font-black">診療のスタイル</h2>
              {STYLES.map((item) => (
                <Chip
                  key={item.key}
                  selected={answers.style === item.key}
                  onClick={() => setAnswers((prev) => ({ ...prev, style: item.key }))}
                  note={item.note}
                >
                  {item.label}
                </Chip>
              ))}
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-black">通院できるペース</h2>
              <div className="grid grid-cols-3 gap-2">
                {VISITS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={answers.maxVisits === item.key}
                    onClick={() => setAnswers((prev) => ({ ...prev, maxVisits: item.key }))}
                    className={`rounded-2xl p-3 text-sm font-bold ${
                      answers.maxVisits === item.key
                        ? "bg-emerald-600 text-white"
                        : "bg-white ring-1 ring-black/10"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-black">自費にかけられる金額の目安</h2>
              <div className="grid grid-cols-2 gap-2">
                {BUDGETS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={answers.budget === item.key}
                    onClick={() => setAnswers((prev) => ({ ...prev, budget: item.key }))}
                    className={`rounded-2xl p-3 text-sm font-bold ${
                      answers.budget === item.key
                        ? "bg-emerald-600 text-white"
                        : "bg-white ring-1 ring-black/10"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => goTo(1)}
                className="w-1/3 rounded-full bg-white p-4 font-bold ring-1 ring-black/10"
              >
                戻る
              </button>
              <button
                type="button"
                onClick={() => goTo(3)}
                className="flex-1 rounded-full bg-emerald-600 p-4 font-black text-white"
              >
                結果を見る
              </button>
            </div>
          </>
        )}

        {/* ---------- STEP 4：結果 ---------- */}
        {step === 3 && plan && (
          <>
            <h1 className="text-2xl font-black">診断結果（目安）</h1>

            <button
              type="button"
              onClick={() => setShowSlides(true)}
              className="w-full rounded-full bg-emerald-600 p-4 font-black text-white print:hidden"
            >
              説明スライドで見せる
            </button>

            {/* 方向性 */}
            <Card className="bg-slate-950 text-white">
              <p className="text-xs font-bold text-emerald-400">想定されるアプローチの方向性</p>
              <p className="mt-2 text-lg font-black leading-snug">{plan.direction}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {answers.symptoms.map((s) => (
                  <span key={s} className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold">
                    {labelOf(SYMPTOMS, s)}
                  </span>
                ))}
              </div>
            </Card>

            {/* 費用感 */}
            <Card>
              <p className="text-xs font-bold text-slate-500">月あたりの費用の目安</p>
              <p className="mt-1 text-4xl font-black">{yen(plan.monthlyTotal)}</p>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
                <div>
                  <p className="text-xs text-slate-500">保険診療</p>
                  <p className="text-lg font-black text-sky-700">{yen(plan.monthlyInsurance)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">自費</p>
                  <p className="text-lg font-black text-amber-600">{yen(plan.monthlySelf)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">3か月の目安</p>
                  <p className="text-lg font-black">{yen(plan.monthlyTotal * 3)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">1年の目安</p>
                  <p className="text-lg font-black">{yen(plan.monthlyTotal * 12)}</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-500">
                保険診療は3割負担を想定した目安です。実際の金額は診察内容によって変わります。
              </p>
            </Card>

            {/* メニュー */}
            <h2 className="pt-2 font-black">おすすめのメニュー案（{plan.items.length}件）</h2>
            <div className="space-y-3">
              {plan.items.map((item) => (
                <article key={item.menu.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={item.menu.insurance ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}>
                      {item.menu.insurance ? "保険診療" : "自費"}
                    </Badge>
                    <Badge className="bg-slate-100 text-slate-700">{item.menu.category}</Badge>
                  </div>
                  <p className="mt-2 break-words font-black">{item.menu.name}</p>
                  <p className="mt-1 break-words text-sm text-slate-600">{item.menu.description}</p>
                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                    <div>
                      <p className="text-[11px] text-slate-500">1回あたり</p>
                      <p className="text-sm font-black">{yen(item.fee)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">頻度</p>
                      <p className="text-sm font-black">{freqLabel(item.times)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">月あたり</p>
                      <p className="text-sm font-black">{yen(item.monthly)}</p>
                    </div>
                  </div>
                  <ul className="mt-3 space-y-1">
                    {item.reasons.map((reason) => (
                      <li key={reason} className="text-xs text-slate-500">
                        ・{reason}
                      </li>
                    ))}
                  </ul>

                  {item.menu.faq.length > 0 && (
                    <details className="mt-3 rounded-xl bg-slate-50 p-3">
                      <summary className="cursor-pointer text-sm font-bold">
                        よくある質問（{item.menu.faq.length}件）
                      </summary>
                      <dl className="mt-3 space-y-3">
                        {item.menu.faq.map((faq) => (
                          <div key={faq.q}>
                            <dt className="break-words text-sm font-bold">Q. {faq.q}</dt>
                            <dd className="mt-1 break-words text-sm text-slate-600">A. {faq.a}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  )}

                  {staffMode && (
                    <div className="mt-3 rounded-xl bg-amber-50 p-3">
                      <p className="text-xs font-bold text-amber-800">伝え方のポイント（スタッフ用）</p>
                      <p className="mt-1 break-words text-sm text-slate-700">{item.menu.talk}</p>
                    </div>
                  )}
                </article>
              ))}
            </div>

            {plan.skipped.length > 0 && (
              <Card>
                <p className="text-sm font-black">余裕があれば検討できる候補</p>
                <p className="mt-1 text-xs text-slate-500">
                  選んだスタイルや予算の範囲に収まらなかったメニューです。
                </p>
                <ul className="mt-3 divide-y divide-slate-100">
                  {plan.skipped.map((item) => (
                    <li key={item.menu.id} className="flex items-center justify-between gap-3 py-3">
                      <span className="min-w-0 break-words text-sm font-bold">{item.menu.name}</span>
                      <span className="shrink-0 text-xs text-slate-500">月 約{yen(item.monthly)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {/* 通院イメージ */}
            <Card>
              <p className="text-sm font-black">通院のイメージ</p>
              <p className="mt-1 text-xs text-slate-500">
                通院は月{plan.visitsPerMonth}回程度。同じ日にまとめて受けられる場合もあります。
              </p>
              <ol className="mt-4 space-y-4">
                <li className="border-l-2 border-emerald-500 pl-3">
                  <p className="text-xs font-bold text-emerald-700">初回</p>
                  <p className="text-sm">
                    問診・診察と基本検査。
                    {plan.items.some((i) => i.menu.id === "blood_detail") && "詳細血液検査も行います。"}
                    {plan.items.some((i) => i.menu.id === "counsel_nutrition") &&
                      "カウンセリングで生活の状況を整理します。"}
                  </p>
                </li>
                <li className="border-l-2 border-emerald-500 pl-3">
                  <p className="text-xs font-bold text-emerald-700">1〜3か月目</p>
                  <ul className="mt-1 space-y-1">
                    {plan.items
                      .filter((i) => i.menu.id !== "base")
                      .map((i) => (
                        <li key={i.menu.id} className="break-words text-sm">
                          ・{i.menu.name}（{freqLabel(i.times)}）
                        </li>
                      ))}
                    <li className="text-sm">・保険診療での経過確認（月1回程度）</li>
                  </ul>
                </li>
                <li className="border-l-2 border-emerald-500 pl-3">
                  <p className="text-xs font-bold text-emerald-700">3か月後</p>
                  <p className="text-sm">変化を振り返り、続けるメニュー・減らすメニューを一緒に見直します。</p>
                </li>
              </ol>
            </Card>

            {/* スタッフ向けの全体ポイント */}
            {staffMode && (
              <Card className="bg-amber-50">
                <p className="text-sm font-black text-amber-800">全体の伝え方のポイント（スタッフ・院長用）</p>
                <ul className="mt-2 space-y-2 text-sm text-slate-700">
                  <li>・最初に「保険診療で状態を確認する」ことを伝え、自費を押し付ける印象を避けます。</li>
                  <li>・費用は「月あたり」「3か月」「1年」の3つで示し、見通しを持ってもらいます。</li>
                  <li>・必ず「診断ではなく目安」「効果には個人差がある」と添えます。</li>
                  <li>・断る・減らす自由があることを明言し、その場で決めさせません。</li>
                  <li>・表現は医療広告ガイドラインに沿って確認してください（効果の断定・体験談の扱いに注意）。</li>
                </ul>
              </Card>
            )}

            {/* 注意書き */}
            <p className="rounded-xl bg-white p-4 text-xs leading-relaxed text-slate-500 ring-1 ring-black/5">
              {NOTICE_TEXT}
            </p>

            <div className="space-y-2 print:hidden">
              <button
                type="button"
                onClick={copySummary}
                className="w-full rounded-full bg-slate-900 p-4 font-black text-white"
              >
                説明用テキストをコピー
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="w-full rounded-full bg-white p-4 font-bold ring-1 ring-black/10"
              >
                印刷する
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => goTo(2)}
                  className="flex-1 rounded-full bg-white p-4 text-sm font-bold ring-1 ring-black/10"
                >
                  条件を変える
                </button>
                <button
                  type="button"
                  onClick={restart}
                  className="flex-1 rounded-full bg-white p-4 text-sm font-bold ring-1 ring-black/10"
                >
                  最初からやり直す
                </button>
              </div>
            </div>
          </>
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 bottom-8 z-50 mx-auto max-w-sm rounded-full bg-slate-900 px-5 py-3 text-center text-sm font-bold text-white shadow-xl"
        >
          {toast}
        </div>
      )}

      {/* ---------- 説明スライド ---------- */}
      {showSlides && plan && (
        <SlideShow answers={answers} plan={plan} onClose={() => setShowSlides(false)} />
      )}

      {/* ---------- 料金設定 ---------- */}
      {showPrices && (
        <Sheet title="料金設定（1回あたり）" onClose={() => setShowPrices(false)}>
          <p className="mb-4 text-xs text-slate-500">
            サンプル料金を、実際の料金に変更できます。変更はこの端末のブラウザに保存されます。
          </p>
          <div className="space-y-4">
            {MENUS.map((menu) => (
              <label key={menu.id} className="block text-sm font-bold">
                <span className="flex items-center gap-2">
                  <Badge className={menu.insurance ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}>
                    {menu.insurance ? "保険" : "自費"}
                  </Badge>
                  <span className="min-w-0 break-words">{menu.name}</span>
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="100"
                  value={prices[menu.id] ?? menu.fee}
                  onChange={(e) => setPrice(menu.id, e.target.value)}
                  className="mt-2 w-full rounded-xl bg-slate-100 p-3 text-base font-normal"
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              if (window.confirm("すべての料金をサンプルの初期値に戻しますか？")) setPrices({});
            }}
            className="mt-6 w-full rounded-full p-3 text-sm font-bold text-red-600 ring-1 ring-red-200"
          >
            初期値に戻す
          </button>
        </Sheet>
      )}
    </div>
  );
}