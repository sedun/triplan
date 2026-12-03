import { z } from "zod";
import { keepVerifiedSources, runStructured, type AIProvider } from "./runner";
import { AGE_GROUP_LABEL, SourceRef, type ChecklistMeta, type TripPlan, type Traveler } from "@/lib/types";

const Item = z.object({
  category: z.string().describe("예: 서류, 전자기기, 의류, 위생/건강, 아이 용품, 기타"),
  label: z.string(),
  reason: z.string().nullable().describe("왜 필요한지 한 줄 (여행지 특성/연령 근거)"),
  priority: z.enum(["essential", "recommended"]),
});

const ChecklistOutput = z.object({
  facts: z.array(
    z.object({
      label: z.string().describe("예: 전압/플러그, 여행 기간 날씨, 입국 요건, 통화/결제, 문화·예절"),
      value: z.string(),
      sources: z.array(SourceRef),
    }),
  ),
  common: z.array(Item).describe("일행이 함께 쓰는 공용 준비물 (멀티어댑터, 상비약 등)"),
  perTraveler: z.array(z.object({ travelerId: z.string(), items: z.array(Item) })),
  notes: z.array(z.string()).describe("확인하지 못한 사항, 주의점"),
});

const SYSTEM = `당신은 꼼꼼한 여행 준비 도우미입니다. 여행지 특성과 동승자의 연령대에 맞는 준비물 체크리스트를 만듭니다.

절차:
1. web_search 로 여행지·여행 기간의 사실 정보를 확인합니다: 전압과 플러그 형태, 해당 기간 평균 기온/강수, 한국 여권 소지자 기준 입국 요건(비자/전자여행허가 등), 통화·결제 수단, 꼭 알아야 할 문화·예절.
   확인한 내용은 facts 에 출처와 함께 적습니다. 확인하지 못한 것은 notes 에 '확인 필요'로 적고 추측하지 마세요.
2. common: 일행이 공유하는 준비물.
3. perTraveler: 각 동승자(travelerId 그대로 사용)별 개인 준비물. 연령대를 반영하세요.
   - 영유아: 기저귀, 분유/젖병, 유모차/아기띠, 아기 상비약, 기내용 간식·장난감 등
   - 어린이: 상비약, 여벌옷, 기내 놀거리, 아동 여권 등
   - 청소년: 학생증, 충전기 등
   - 시니어: 복용 약과 처방전(영문), 편한 신발, 보조 기구 등
   - 메모가 있으면(예: 알레르기, 지병) 반영
4. 공용 항목을 개인별로 중복해서 넣지 마세요. 항목 이름은 짧고 구체적으로.
5. 여행지 특성에서 나온 항목은 reason 에 근거를 적습니다(예: 'A/B형 플러그, 100V').

한국어로 작성하고, sources 에는 실제로 검색/열람한 URL만 넣으세요. 결과는 submit_checklist 도구로 제출하세요.`;

export type GeneratedChecklist = {
  meta: ChecklistMeta;
  items: { travelerId: string | null; category: string; label: string; reason: string | null; priority: "essential" | "recommended" }[];
};

export async function generateChecklist(provider: AIProvider, plan: TripPlan, travelers: Traveler[]): Promise<GeneratedChecklist> {
  const payload = {
    title: plan.title,
    startDate: plan.startDate,
    endDate: plan.endDate,
    destinations: plan.destinations,
    flights: plan.flights.map((f) => ({ from: f.departure.airportIata, to: f.arrival.airportIata, airline: f.airline })),
    activities: plan.days.flatMap((d) => d.items.map((i) => i.title)).slice(0, 60),
    travelers: travelers.map((t) => ({ travelerId: t.id, name: t.name, ageGroup: AGE_GROUP_LABEL[t.ageGroup], note: t.note })),
  };
  const { data, visitedSources } = await runStructured(provider, {
    system: SYSTEM,
    input: [{ type: "text", text: `<trip>\n${JSON.stringify(payload, null, 2)}\n</trip>` }],
    result: {
      name: "submit_checklist",
      description: "여행지 사실 정보와 공용/개인별 준비물 체크리스트를 제출한다.",
      schema: ChecklistOutput,
    },
    webSearch: { maxUses: 8 },
    effort: "medium",
  });

  const ids = new Set(travelers.map((t) => t.id));
  const items: GeneratedChecklist["items"] = [
    ...data.common.map((i) => ({ ...i, travelerId: null })),
    ...data.perTraveler.filter((p) => ids.has(p.travelerId)).flatMap((p) => p.items.map((i) => ({ ...i, travelerId: p.travelerId }))),
  ];
  return {
    meta: {
      facts: data.facts.map((f) => ({ ...f, sources: keepVerifiedSources(f.sources, visitedSources) })),
      notes: data.notes,
      generatedAt: new Date().toISOString(),
    },
    items,
  };
}
