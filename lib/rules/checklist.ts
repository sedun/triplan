import type { AgeGroup, ChecklistMeta, Traveler, TripPlan } from "@/lib/types";
import type { GeneratedChecklist } from "@/lib/ai/checklist";
import { getWeather, type WeatherSummary } from "@/lib/weather";
import { COUNTRIES, needsAdapter, SAFETY_URL } from "./countries";

type Item = GeneratedChecklist["items"][number];
const item = (travelerId: string | null, category: string, label: string, reason: string | null, essential = false): Item => ({
  travelerId,
  category,
  label,
  reason,
  priority: essential ? "essential" : "recommended",
});

const BY_AGE: Record<AgeGroup, [string, string, string | null, boolean?][]> = {
  infant: [
    ["아이 용품", "기저귀 (일수 × 하루 사용량 + 여유분)", null, true],
    ["아이 용품", "물티슈·손수건", null],
    ["아이 용품", "분유·젖병·보온병", "기내 반입은 필요한 분량만 가능", true],
    ["아이 용품", "이유식·아기 간식", null],
    ["아이 용품", "유모차 또는 아기띠", "유모차는 탑승구까지 사용 후 위탁 가능한 경우가 많음"],
    ["위생/건강", "아기 상비약 (해열제·체온계)", null, true],
    ["의류", "여벌옷 2~3벌 (기내용 포함)", null],
    ["기타", "기내용 장난감·애착 물품", null],
  ],
  child: [
    ["위생/건강", "어린이 상비약 (해열제·멀미약)", null, true],
    ["의류", "여벌옷 (기내용 1벌)", null],
    ["기타", "기내 놀거리 (책·태블릿·이어폰)", null],
    ["기타", "간식·물병", null],
  ],
  teen: [
    ["서류", "학생증 (국제학생증이 있으면 할인)", null],
    ["전자기기", "휴대폰 충전기·이어폰", null],
  ],
  adult: [
    ["전자기기", "휴대폰 충전기", null],
    ["위생/건강", "개인 복용 약", null],
  ],
  senior: [
    ["위생/건강", "복용 중인 약 (여행 일수 + 여유분)", null, true],
    ["서류", "영문 처방전·진단서 (복용 약 설명용)", "현지에서 약을 설명하거나 세관에서 확인 요청 시 필요"],
    ["의류", "편한 신발", "도보 이동이 많은 일정 대비"],
    ["의류", "얇은 겉옷·무릎담요", "기내·실내 냉방 대비"],
    ["기타", "보조 기구 (지팡이 등, 사용 시)", null],
  ],
};

/** AI 없이, 여행지 정보 표 + 날씨 + 연령대 규칙으로 체크리스트를 만든다 */
export async function ruleChecklist(plan: TripPlan, travelers: Traveler[]): Promise<GeneratedChecklist> {
  const codes = [...new Set(plan.destinations.map((d) => d.countryCode.toUpperCase()))];
  const abroad = codes.some((c) => c !== "KR");
  const facts: ChecklistMeta["facts"] = [];
  const notes: string[] = [];
  const items: Item[] = [];

  // 여행지 정보
  for (const code of codes) {
    const c = COUNTRIES[code];
    if (!c) {
      notes.push(`${code}: 전압·플러그 정보가 등록되지 않은 나라입니다. 출발 전 직접 확인하세요.`);
      continue;
    }
    if (code !== "KR") {
      facts.push({
        label: `${c.name} 전압/플러그`,
        value: `${c.voltage}V, ${c.plugs.join("/")}형${needsAdapter(c) ? " — 한국 플러그가 맞지 않아 어댑터 필요" : " — 한국 플러그 사용 가능"}${c.tips ? ` (${c.tips.join(", ")})` : ""}`,
        sources: [],
      });
      if (needsAdapter(c)) items.push(item(null, "전자기기", `${c.plugs.join("/")}형 멀티 어댑터`, `${c.name}는 ${c.plugs.join("/")}형 플러그`, true));
      if (c.voltage < 200) items.push(item(null, "전자기기", "고전력 기기 전압 확인 (헤어드라이어·고데기)", `${c.name}는 ${c.voltage}V. 충전기는 대부분 프리볼트(100~240V)지만 고전력 기기는 220V 전용인 경우가 많음`));
      if (c.entry) {
        facts.push({ label: `${c.name} 입국 사전 준비`, value: `${c.entry.label} — 출발 전 공식 사이트에서 최신 요건 확인`, sources: [{ title: c.entry.label, url: c.entry.url }] });
        items.push(item(null, "서류", c.entry.label, "출발 전 공식 사이트에서 신청·확인", true));
      }
    }
  }
  if (abroad) {
    facts.push({ label: "입국 요건·안전 정보", value: "비자·입국 규정은 바뀔 수 있습니다. 외교부 해외안전여행에서 최신 정보를 확인하세요.", sources: [{ title: "외교부 해외안전여행", url: SAFETY_URL }] });
  }

  // 날씨
  const place = plan.destinations.find((d) => d.city)?.city ?? plan.destinations[0]?.countryName;
  let w: WeatherSummary | null = null;
  if (place && plan.startDate) {
    w = await getWeather(place, plan.startDate, plan.endDate).catch(() => null);
    if (!w) notes.push("날씨 정보를 가져오지 못했습니다. 출발 전 일기예보를 확인하세요.");
  } else {
    notes.push("여행 날짜 또는 도시가 없어 날씨를 확인하지 못했습니다.");
  }
  if (w) {
    const basis = w.basis === "forecast" ? "일기예보" : `작년 같은 기간(${w.from}~${w.to}) 실제 관측값`;
    facts.push({
      label: "날씨",
      value: `${w.place}: 최고 평균 ${w.tMaxAvg}℃ / 최저 평균 ${w.tMinAvg}℃, 강수 ${w.precipTotal}mm (비 온 날 ${w.rainyDays}일) — ${basis}`,
      sources: [{ title: "Open-Meteo", url: "https://open-meteo.com/" }],
    });
    if (w.tMinAvg <= 5) items.push(item(null, "의류", "두꺼운 외투·장갑·목도리", `최저 평균 ${w.tMinAvg}℃`, true));
    else if (w.tMinAvg <= 14) items.push(item(null, "의류", "겉옷 (니트·자켓)", `최저 평균 ${w.tMinAvg}℃`));
    if (w.tMaxAvg >= 27) {
      items.push(item(null, "위생/건강", "선크림·모자·선글라스", `최고 평균 ${w.tMaxAvg}℃`));
      items.push(item(null, "의류", "통기성 좋은 옷·여벌 티셔츠", `최고 평균 ${w.tMaxAvg}℃`));
    }
    if (w.rainyDays >= 2 || w.precipTotal >= 10) items.push(item(null, "기타", "접이식 우산 또는 우비", `기간 중 비 온 날 ${w.rainyDays}일`));
  }

  // 공용 기본
  items.push(
    item(null, "위생/건강", "상비약 (해열진통제·소화제·밴드)", null, true),
    item(null, "전자기기", "보조배터리", "위탁 수하물 불가, 기내 반입만 가능"),
    item(null, "서류", "항공권·숙소 바우처 (오프라인 저장)", "Triplan 화면도 오프라인으로 열람 가능"),
  );
  if (abroad) {
    items.push(
      item(null, "서류", "여행자보험 가입 확인", null),
      item(null, "기타", "해외 결제 카드·현지 통화 약간", null),
      item(null, "전자기기", "현지 데이터 (eSIM·유심·로밍)", null),
    );
  }

  // 개인별
  for (const t of travelers) {
    if (abroad) {
      items.push(item(t.id, "서류", t.ageGroup === "infant" || t.ageGroup === "child" ? "아동 여권" : "여권", "유효기간이 넉넉한지 확인 (6개월 이상 요구하는 나라가 많음)", true));
    } else if (t.ageGroup !== "infant" && t.ageGroup !== "child") {
      items.push(item(t.id, "서류", "신분증", "국내선 탑승 시 필요", true));
    }
    for (const [cat, label, reason, ess] of BY_AGE[t.ageGroup]) items.push(item(t.id, cat, label, reason, ess));
    if (t.note) items.push(item(t.id, "위생/건강", `참고사항 준비: ${t.note}`, "등록된 참고사항 (알레르기·지병 등은 영문 메모도 준비)", true));
  }

  notes.push("이 목록은 규칙 기반 기본 목록입니다. 일정에 맞게 항목을 추가·삭제하세요.");
  return { meta: { facts, notes, generatedAt: new Date().toISOString() }, items };
}
