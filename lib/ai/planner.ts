import { randomUUID } from "node:crypto";
import { z } from "zod";
import { keepVerifiedSources, runStructured, type AIProvider } from "./runner";
import { findPlace, mapsConfigured, openingCheck, travelMinutes } from "@/lib/maps";
import {
  AGE_GROUP_LABEL,
  BOOKING_KINDS,
  ITEM_CATEGORIES,
  SourceRef,
  type FamilyProfile,
  type ItineraryDay,
  type ItineraryItem,
  type PlanProposal,
  type Traveler,
  type TripPlan,
} from "@/lib/types";

const PlannerOutput = z.object({
  notes: z.array(z.string()).describe("여행 전체에 대한 짧은 안내 2~6개 (예: 도착일은 가볍게, 비 오는 날 대안)"),
  days: z.array(
    z.object({
      dayNumber: z.number().int(),
      date: z.string().describe("YYYY-MM-DD"),
      title: z.string().describe("그 날의 짧은 제목 (예: '오사카성·도톤보리')"),
      items: z.array(
        z.object({
          keepId: z.string().nullable().describe("사용자 확정 일정을 그대로 둘 때 그 일정의 id. 새로 제안하는 일정이면 null"),
          time: z.string().describe("시작 시각 HH:MM (현지)"),
          durationMin: z.number().int().describe("머무는 시간(분). 이동 시간 제외"),
          title: z.string(),
          location: z.string().nullable().describe("지도에서 검색 가능한 장소명 + 도시 (예: '오사카성 천수각, 오사카'). 이동·휴식이면 null 가능"),
          category: z.enum(ITEM_CATEGORIES),
          description: z.string().nullable().describe("무엇을 하는지 1~2문장"),
          familyNote: z.string().nullable().describe("이 가족에게 맞춘 팁 (유모차 동선, 수유실, 계단, 휴식 등). 해당 없으면 null"),
          travelMinFromPrev: z.number().int().nullable().describe("직전 일정 장소에서 이곳까지 예상 이동 시간(분). 첫 일정이면 숙소/공항 기준, 모르면 null"),
          booking: z
            .object({ kind: z.enum(BOOKING_KINDS), keywords: z.string().describe("예약 검색어 (예: '유니버설 스튜디오 재팬 입장권')") })
            .nullable()
            .describe("입장권·투어·체험·식당 예약 등 사전 예약이 필요하거나 유리하면 지정, 아니면 null"),
          sources: z.array(SourceRef).describe("영업시간·휴무·연령 제한 등을 확인한 출처 (실제로 검색/열람한 것만)"),
        }),
      ),
    }),
  ),
  sources: z.array(SourceRef),
});

const SYSTEM = `당신은 가족 여행 일정을 현실적으로 짜는 전문 플래너입니다.

입력: 확정된 항공편, 사용자가 입력한 확정 일정(id 포함), 동승자 연령대, 가족 여행 조건, 여행 날짜.
출력: 날짜별 상세 일정. 결과는 submit_plan 도구로 제출하세요.

반드시 지킬 것:
1. 확정 일정(fixedItems)은 모두 keepId 로 포함하고 시간·장소를 바꾸지 마세요. 빈 시간만 채웁니다.
2. 항공편: 도착일은 도착 시각 + 입국·짐 찾기·공항 이동(아이 동반이면 최소 2시간) 이후부터, 출국일은 국제선 출발 3시간 전 공항 도착이 되도록 그 전에 일정을 끝냅니다.
3. 하루 시작/종료 시각(dayStart/dayEnd)과 낮잠·휴식 시간(napWindow)을 지킵니다. 낮잠 시간에는 숙소 휴식이나 유모차로 쉬엄쉬엄 가능한 일정만 두세요.
4. 여행 속도: relaxed = 하루 주요 일정 2~3개, normal = 3~4개, packed = 5~6개 (식사 제외).
5. 아침·점심·저녁 식사를 넣고(category food), 영유아·시니어가 있으면 1.5~2시간마다 휴식을 고려합니다.
6. 같은 지역끼리 묶어 이동을 줄이고, 이동 수단(transport)에 맞는 현실적인 이동 시간을 travelMinFromPrev 에 적으세요.
7. 실제로 존재하는 장소만 쓰고, 영업일·영업시간·연령/키 제한을 web_search 로 확인하세요. 확인한 출처를 sources 에 넣습니다. 그 요일에 휴무인 곳은 넣지 마세요.
8. 유모차(stroller)·이동 제약(mobility)이 있으면 계단 많은 곳, 오래 걷는 곳은 피하거나 familyNote 로 대안을 적습니다.
9. 숙소(lodging)가 있으면 하루의 시작과 끝을 숙소 기준으로 생각합니다.
10. 사전 예약이 필요한 입장권·체험·투어는 booking 에 검색어를 적습니다. 특정 업체·가격을 지어내지 마세요.
11. 모든 텍스트는 한국어(고유명사 원문 병기 가능).`;

function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  while (d <= e && out.length < 30) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const toMin = (t: string | null | undefined) => {
  const m = t?.match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const hhmm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

export class PlanInputError extends Error {}

export async function generateProposal(
  provider: AIProvider,
  plan: TripPlan,
  travelers: Traveler[],
  family: FamilyProfile,
): Promise<PlanProposal> {
  if (!plan.startDate || !plan.endDate)
    throw new PlanInputError("여행 시작일과 종료일이 있어야 일정을 짤 수 있습니다. ‘일정·항공 수정’에서 날짜를 입력하세요.");
  if (travelers.length === 0) throw new PlanInputError("동승자를 한 명 이상 등록하세요 (준비물 탭).");
  const dates = dateRange(plan.startDate, plan.endDate);
  if (dates.length === 0) throw new PlanInputError("종료일이 시작일보다 빠릅니다.");

  const fixed = plan.days.flatMap((d) =>
    d.items
      .filter((i) => i.origin !== "ai")
      .map((i) => ({ id: i.id, date: d.date ?? dates[d.dayNumber - 1] ?? null, time: i.time, title: i.title, location: i.location, description: i.description })),
  );
  const payload = {
    today: new Date().toISOString().slice(0, 10),
    destinations: plan.destinations,
    days: dates.map((date, i) => ({ dayNumber: i + 1, date, weekday: ["일", "월", "화", "수", "목", "금", "토"][new Date(`${date}T12:00:00Z`).getUTCDay()] })),
    flights: plan.flights.map((f) => ({
      flightNumber: f.flightNumber,
      from: f.departure.airportIata ?? f.departure.city,
      departureLocal: f.departure.localDateTime ?? f.departure.timeAsWritten,
      to: f.arrival.airportIata ?? f.arrival.city,
      arrivalLocal: f.arrival.localDateTime ?? f.arrival.timeAsWritten,
    })),
    fixedItems: fixed,
    travelers: travelers.map((t) => ({ ageGroup: AGE_GROUP_LABEL[t.ageGroup], note: t.note })),
    family,
  };

  const { data, visitedSources, provider: used, model } = await runStructured(provider, {
    system: SYSTEM,
    input: [{ type: "text", text: `<trip>\n${JSON.stringify(payload, null, 2)}\n</trip>\n모든 날짜(days)에 대해 일정을 만들어 submit_plan 으로 제출하세요.` }],
    result: { name: "submit_plan", description: "날짜별 가족 여행 일정을 제출한다.", schema: PlannerOutput },
    webSearch: { maxUses: 8 },
    effort: "medium",
  });

  /* ---------- AI 결과 정리: 확정 일정 보존 ---------- */
  const fixedById = new Map(plan.days.flatMap((d) => d.items.map((i) => [i.id, { item: i, dayNumber: d.dayNumber }] as const)));
  const used_ = new Set<string>();
  type WorkDay = ItineraryDay & { items: (ItineraryItem & { _travelAi?: number | null })[] };
  const days: WorkDay[] = dates.map((date, i): WorkDay => {
    const aiDay = data.days.find((d) => d.date === date) ?? data.days.find((d) => d.dayNumber === i + 1);
    const items: (ItineraryItem & { _travelAi?: number | null })[] = [];
    for (const it of aiDay?.items ?? []) {
      const orig = it.keepId ? fixedById.get(it.keepId)?.item : undefined;
      if (orig && !used_.has(orig.id) && orig.origin !== "ai") {
        used_.add(orig.id);
        items.push({
          ...orig,
          origin: "input",
          time: orig.time ?? it.time,
          durationMin: it.durationMin,
          category: it.category,
          familyNote: it.familyNote,
          booking: it.booking,
          sources: keepVerifiedSources(it.sources, visitedSources),
          _travelAi: it.travelMinFromPrev,
        });
      } else if (!it.keepId) {
        items.push({
          id: randomUUID(),
          time: it.time,
          title: it.title,
          location: it.location,
          description: it.description,
          origin: "ai",
          durationMin: it.durationMin,
          category: it.category,
          familyNote: it.familyNote,
          booking: it.booking,
          sources: keepVerifiedSources(it.sources, visitedSources),
          _travelAi: it.travelMinFromPrev,
        });
      }
    }
    return { dayNumber: i + 1, date, title: aiDay?.title ?? null, items };
  });
  const notes = [...data.notes];
  // AI가 빠뜨린 확정 일정은 원래 날짜에 되돌려 놓는다
  for (const [id, { item, dayNumber }] of fixedById) {
    if (used_.has(id) || item.origin === "ai") continue;
    const day = days.find((d) => d.dayNumber === dayNumber) ?? days[0];
    day.items.push({ ...item, origin: "input", warnings: ["AI 일정안에서 빠져 있어 원래 날짜에 다시 넣었습니다. 시간을 확인하세요."] });
  }
  for (const d of days) d.items.sort((a, b) => (toMin(a.time) ?? 9999) - (toMin(b.time) ?? 9999));

  const validation = await validateDays(days, family, plan);
  notes.push(...validation.notes);

  for (const d of days) for (const it of d.items) delete (it as { _travelAi?: unknown })._travelAi;
  return {
    days,
    notes,
    sources: keepVerifiedSources(data.sources, visitedSources),
    validation: validation.usedMaps ? "google" : "none",
    provider: `${used}:${model}`,
    generatedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* 현실성 검증: 지도(있으면) + 규칙                                       */
/* ------------------------------------------------------------------ */

const PACE_LIMIT = { relaxed: 3, normal: 4, packed: 6 } as const;

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift()!);
  }));
}

export async function validateDays(
  days: (ItineraryDay & { items: (ItineraryItem & { _travelAi?: number | null })[] })[],
  family: FamilyProfile,
  plan: TripPlan,
): Promise<{ usedMaps: boolean; notes: string[] }> {
  const notes: string[] = [];
  const useMaps = mapsConfigured();
  const warn = (it: ItineraryItem, msg: string) => {
    it.warnings = [...(it.warnings ?? []), msg];
  };

  // 1) 장소 확인·영업시간 (지도 API)
  if (useMaps) {
    const targets = days.flatMap((d) => d.items.filter((i) => i.location && i.category !== "transport").map((i) => ({ d, i })));
    await pool(targets, 5, async ({ d, i }) => {
      const p = await findPlace(i.location!);
      if (!p) {
        if (i.origin === "ai") warn(i, "지도에서 이 장소를 찾지 못했습니다. 이름이 틀렸거나 없는 곳일 수 있어요.");
        return;
      }
      const oc = d.date ? openingCheck(p.periods, d.date, i.time, i.durationMin ?? null) : { hoursToday: null, open: null };
      i.place = { placeId: p.placeId, name: p.name, address: p.address, lat: p.lat, lng: p.lng, mapsUrl: p.mapsUrl, hoursToday: oc.hoursToday };
      if (p.businessStatus === "CLOSED_PERMANENTLY") warn(i, "지도에 폐업으로 표시된 곳입니다.");
      else if (p.businessStatus === "CLOSED_TEMPORARILY") warn(i, "지도에 임시 휴업으로 표시된 곳입니다.");
      if (oc.open === false && i.category !== "rest" && i.category !== "lodging")
        warn(i, oc.hoursToday === "휴무" ? "이 날은 휴무일 수 있어요 (지도 영업시간 기준)." : `방문 시간에 영업하지 않을 수 있어요 (그 날 영업: ${oc.hoursToday}).`);
    });
  }

  // 2) 이동 시간 + 일정 간격
  for (const d of days) {
    const its = d.items;
    for (let k = 0; k < its.length - 1; k++) {
      const a = its[k];
      const b = its[k + 1];
      let travel: { minutes: number; mode: string; basis: "google" | "ai" } | null = null;
      if (useMaps && a.place && b.place) {
        const t = await travelMinutes(a.place, b.place, family.transport);
        if (t) travel = { ...t, basis: "google" };
      }
      if (!travel && b._travelAi != null) travel = { minutes: b._travelAi, mode: "예상", basis: "ai" };
      a.travelToNext = travel;
      const aEnd = (toMin(a.time) ?? NaN) + (a.durationMin ?? 0);
      const bStart = toMin(b.time);
      if (travel && bStart != null && !Number.isNaN(aEnd)) {
        const gap = bStart - aEnd;
        if (gap + 5 < travel.minutes)
          warn(b, `앞 일정이 ${hhmm(aEnd)}에 끝나는데 이동이 약 ${travel.minutes}분 걸려요${travel.basis === "ai" ? " (AI 추정)" : ""}. 시간을 늦추거나 앞 일정을 줄이세요.`);
      }
    }
  }

  // 3) 가족 조건 규칙
  const start = toMin(family.dayStart)!;
  const end = toMin(family.dayEnd)!;
  const nap = family.napWindow?.split("-").map(toMin) as [number, number] | undefined;
  for (const d of days) {
    let main = 0;
    for (const it of d.items) {
      const s = toMin(it.time);
      if (s == null) continue;
      const e = s + (it.durationMin ?? 0);
      if (it.origin === "ai" && (s < start - 15 || e > end + 15)) warn(it, `가족 일과(${family.dayStart}–${family.dayEnd})를 벗어나요.`);
      if (nap && it.origin === "ai" && !["rest", "lodging", "food", "transport"].includes(it.category ?? "") && s < nap[1] && e > nap[0])
        warn(it, `낮잠·휴식 시간(${family.napWindow})과 겹쳐요.`);
      if (["sight", "activity", "shopping"].includes(it.category ?? "")) main++;
    }
    if (main > PACE_LIMIT[family.pace]) notes.push(`Day ${d.dayNumber}: 주요 일정이 ${main}개로, 고른 여행 속도보다 많아요.`);
  }

  // 4) 항공편 전후 여유 (같은 날 비행 전 일정은 출발 3시간 전까지, 도착 후 90분은 비움)
  for (const f of plan.flights) {
    const arr = f.arrival.localDateTime;
    const dep = f.departure.localDateTime;
    const depT = dep ? toMin(dep.slice(11, 16)) : null;
    if (arr) {
      const day = days.find((d) => d.date === arr.slice(0, 10));
      const t = toMin(arr.slice(11, 16));
      const from = dep?.slice(0, 10) === arr.slice(0, 10) ? depT ?? 0 : 0; // 비행 전 일정은 제외
      for (const it of day?.items ?? []) {
        const s = toMin(it.time);
        if (it.origin === "ai" && t != null && s != null && s >= from && s < t + 90)
          warn(it, `${f.flightNumber ?? "항공편"} 도착(${arr.slice(11, 16)}) 직후라 입국·이동 시간이 부족할 수 있어요.`);
      }
    }
    if (dep && depT != null) {
      const day = days.find((d) => d.date === dep.slice(0, 10));
      for (const it of day?.items ?? []) {
        const s = toMin(it.time);
        if (it.origin === "ai" && s != null && s < depT && s + (it.durationMin ?? 0) > depT - 180)
          warn(it, `${f.flightNumber ?? "항공편"} 출발(${dep.slice(11, 16)}) 3시간 전까지 공항에 가기 어려울 수 있어요.`);
      }
    }
  }

  if (!useMaps) notes.push("지도 API 키가 없어 장소·영업시간·이동 시간은 AI 추정치입니다. 방문 전 지도 링크로 확인하세요.");
  return { usedMaps: useMaps, notes };
}
