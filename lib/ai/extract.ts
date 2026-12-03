import { randomUUID } from "node:crypto";
import { z } from "zod";
import { runStructured, type AIInputPart, type AIProvider } from "./runner";
import type { TripPlan } from "@/lib/types";

const Endpoint = z.object({
  airportIata: z.string().nullable().describe("입력에 적힌 공항 IATA 코드. 적혀 있지 않고 공항명만 있으면 널리 알려진 코드로 변환 가능, 모호하면 null"),
  airportName: z.string().nullable(),
  city: z.string().nullable(),
  terminal: z.string().nullable().describe("입력에 적힌 터미널만. 없으면 null (추측 금지)"),
  localDateTime: z.string().nullable().describe("현지 시각 'YYYY-MM-DDTHH:mm'. 날짜·연도가 입력으로 확정되지 않으면 null"),
  timeAsWritten: z.string().nullable().describe("입력에 적힌 시간 표기를 그대로 (예: '10:25', '+1 06:10')"),
});

export const ExtractOutput = z.object({
  hasTravelContent: z.boolean().describe("입력에 여행 일정/항공 예약 정보가 실제로 들어 있는지"),
  notTravelReason: z.string().nullable(),
  title: z.string().describe("짧은 여행 제목 (예: '오사카·교토 4박 5일 가족여행')"),
  summary: z.string().nullable(),
  startDate: z.string().nullable().describe("YYYY-MM-DD, 확정 불가 시 null"),
  endDate: z.string().nullable(),
  destinations: z.array(
    z.object({
      countryCode: z.string().describe("ISO 3166-1 alpha-2 (예: JP, KR, FR)"),
      countryName: z.string(),
      city: z.string().nullable(),
    }),
  ),
  flights: z.array(
    z.object({
      flightNumber: z.string().nullable().describe("입력에 적힌 편명 그대로 (예: KE723). 없으면 null"),
      airline: z.string().nullable(),
      departure: Endpoint,
      arrival: Endpoint,
      bookingRef: z.string().nullable(),
      sourceQuote: z.string().describe("이 항공편 정보를 뽑은 입력 원문 부분을 그대로 인용"),
    }),
  ),
  days: z.array(
    z.object({
      dayNumber: z.number().int(),
      date: z.string().nullable(),
      title: z.string().nullable(),
      items: z.array(
        z.object({
          time: z.string().nullable(),
          title: z.string(),
          location: z.string().nullable(),
          description: z.string().nullable(),
        }),
      ),
    }),
  ),
  missingInfo: z.array(z.string()).describe("확정하지 못했거나 입력에서 서로 충돌하는 정보 목록 (사용자 확인 필요)"),
});
export type ExtractOutput = z.infer<typeof ExtractOutput>;

export const EXTRACT_SYSTEM = `당신은 여행 일정표·항공권 예약 내역에서 정보를 "있는 그대로" 옮겨 적는 추출기입니다.

절대 규칙:
1. 입력(텍스트, 이미지, 문서)에 명시된 정보만 기록합니다. 편명·시간·공항·터미널·날짜를 추측하거나 보완하지 마세요.
2. 입력에 없는 값은 반드시 null 로 둡니다. 그럴듯한 값을 채우는 것은 심각한 오류입니다.
3. 시간은 입력에 적힌 현지 시각 그대로 옮기고, 시간대 변환을 하지 마세요. 날짜/연도가 입력에 없으면 localDateTime 은 null, timeAsWritten 에만 적습니다.
4. 서로 충돌하는 정보(예: 두 곳에 다른 출발 시간)는 임의로 고르지 말고 missingInfo 에 적습니다.
5. 일정(days)은 입력에 있는 일정만 옮깁니다. 관광지·식당을 새로 추가하지 마세요. 경로 추천은 다른 단계에서 합니다.
6. URL 문자열 자체에서 내용을 추론하지 마세요. 제공된 본문만 근거로 삼습니다.
7. 입력에 여행 정보가 전혀 없으면 hasTravelContent=false 와 이유를 적고 나머지는 비웁니다.
8. 모든 설명 텍스트는 한국어로 씁니다(고유명사·편명·코드는 원문 유지).

결과는 반드시 submit_extraction 도구로 제출하세요.`;

export async function extractTrip(provider: AIProvider, input: AIInputPart[]): Promise<ExtractOutput> {
  const { data } = await runStructured(provider, {
    system: EXTRACT_SYSTEM,
    input,
    result: {
      name: "submit_extraction",
      description: "입력에서 추출한 여행 기본 정보·항공편·일정을 제출한다.",
      schema: ExtractOutput,
    },
    effort: "high",
  });
  return data;
}

/** "제2여객터미널", "Terminal 1", "T2" → "2" / 숫자가 없으면 원문 유지 */
function normTerminal(t: string | null): string | null {
  if (!t?.trim()) return null;
  const m = t.match(/(?:^|[^0-9])(\d{1,2})(?:[^0-9]|$)/) ?? t.match(/^\s*T\s*([A-Z0-9]+)\s*$/i);
  return m ? m[1] : t.trim();
}

export function extractionToPlan(x: ExtractOutput, inputWarnings: string[]): TripPlan {
  return {
    title: x.title,
    summary: x.summary,
    startDate: x.startDate,
    endDate: x.endDate,
    destinations: x.destinations.map((d) => ({ ...d, countryCode: d.countryCode.toUpperCase() })),
    flights: x.flights.map((f) => ({
      id: randomUUID(),
      flightNumber: f.flightNumber ? f.flightNumber.replace(/\s+/g, "").toUpperCase() : null,
      airline: f.airline,
      departure: { ...f.departure, terminal: normTerminal(f.departure.terminal) },
      arrival: { ...f.arrival, terminal: normTerminal(f.arrival.terminal) },
      bookingRef: f.bookingRef,
      sourceQuote: f.sourceQuote,
      verification: null,
      departureGuide: null,
      arrivalGuide: null,
    })),
    days: x.days.map((d) => ({
      dayNumber: d.dayNumber,
      date: d.date,
      title: d.title,
      items: d.items.map((i) => ({ id: randomUUID(), ...i })),
    })),
    route: null,
    missingInfo: x.missingInfo,
    inputWarnings,
  };
}
