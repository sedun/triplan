/** 여행지 국가 코드 → 디자인 테마. AI가 아닌 결정적 규칙으로 고른다. */
export type ThemeKey =
  | "japan"
  | "korea"
  | "usa"
  | "europe"
  | "sea"
  | "greater-china"
  | "oceania"
  | "world";

export const THEMES: Record<ThemeKey, { name: string; motif: string }> = {
  japan: { name: "일본", motif: "⛩️" },
  korea: { name: "국내", motif: "🏯" },
  usa: { name: "미주", motif: "🗽" },
  europe: { name: "유럽", motif: "🏰" },
  sea: { name: "동남아", motif: "🌴" },
  "greater-china": { name: "중화권", motif: "🏮" },
  oceania: { name: "오세아니아", motif: "🦘" },
  world: { name: "세계", motif: "✈️" },
};

const EUROPE = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MC NL NO PL PT RO SM SK SI ES SE CH GB VA AD AL BA ME MK RS UA".split(" "),
);
const SEA = new Set("TH VN PH ID MY SG KH LA MM BN TL MV".split(" "));
const AMERICAS = new Set("US CA MX".split(" "));
const CHINA = new Set("CN HK MO TW".split(" "));
const OCEANIA = new Set("AU NZ GU MP FJ PW".split(" "));

export function themeFor(countryCodes: string[]): ThemeKey {
  const codes = countryCodes.map((c) => c.toUpperCase());
  // 해외 목적지가 있으면 그것을 우선
  const primary = codes.find((c) => c !== "KR") ?? codes[0];
  if (!primary) return "world";
  if (primary === "KR") return "korea";
  if (primary === "JP") return "japan";
  if (AMERICAS.has(primary)) return "usa";
  if (EUROPE.has(primary)) return "europe";
  if (SEA.has(primary)) return "sea";
  if (CHINA.has(primary)) return "greater-china";
  if (OCEANIA.has(primary)) return "oceania";
  return "world";
}
