import { z } from "zod";
import { keepVerifiedSources, runStructured, type AIProvider } from "./runner";
import { flightApiConfigured, verifyWithFlightApi } from "@/lib/flights/provider";
import { RouteDay, SourceRef, type FlightVerification, type TripPlan } from "@/lib/types";

const EnrichOutput = z.object({
  flightChecks: z.array(
    z.object({
      flightId: z.string(),
      status: z.enum(["match", "mismatch", "not_found", "unverified"]),
      details: z.array(z.string()).describe("일치/불일치 근거. 불일치면 '입력 X ↔ 검색 Y' 형식"),
      sources: z.array(SourceRef),
    }),
  ),
  airportGuides: z.array(
    z.object({
      flightId: z.string(),
      side: z.enum(["departure", "arrival"]),
      airportIata: z.string(),
      airportName: z.string(),
      terminal: z.string().nullable().describe("이 항공편이 이용하는 터미널. 입력 또는 출처로 확인된 경우만"),
      terminalInfo: z.string().nullable().describe("터미널 위치·이동 방법 등 상세"),
      tips: z.array(z.string()).describe("공항 이용 팁 3~6개 (권장 도착 시간, 이동, 수속, 환승 등)"),
      sources: z.array(SourceRef),
    }),
  ),
  route: z.object({
    days: z.array(RouteDay),
    sources: z.array(SourceRef),
  }),
});

const SYSTEM = `당신은 정확성을 최우선으로 하는 여행 플래너입니다. 사용자가 확정한 여행 정보(JSON)를 받아 세 가지를 만듭니다.

1) flightChecks — 항공편 대조 (지시가 있을 때만)
- web_search 로 각 편명의 정기 운항 스케줄(출발/도착 공항, 시각, 터미널)을 찾아 입력값과 비교합니다.
- 신뢰할 출처(항공사·공항 공식, FlightAware, Flightradar24 등)에서 확인된 경우에만 match/mismatch 를 씁니다.
- 확인하지 못하면 반드시 unverified 입니다. 추측으로 match 라고 하지 마세요.
- 입력값을 고치지 않습니다. 차이만 보고합니다.

2) airportGuides — 각 항공편의 출발/도착 공항 안내
- 해당 항공사가 쓰는 터미널, 터미널 간 이동, 시내 이동 수단, 권장 도착 시간, 수속/보안 팁 등.
- 검색으로 확인한 사실만 쓰고, 출처 URL을 sources 에 넣습니다.

3) route — AI 추천 여행 경로
- 사용자 일정(days)의 장소들을 날짜별로 효율적인 순서·이동 수단·예상 소요 시간으로 정리합니다.
- 사용자 일정에 없는 장소를 일정처럼 추가하지 마세요. 필요하면 tips 에 '추천'임을 밝혀 짧게 제안합니다.
- 소요 시간은 확실하지 않으면 '약 30분' 처럼 근사치로 쓰거나 null.

공통: 한국어로 작성. sources 에는 실제로 검색/열람한 URL만 넣습니다(지어낸 URL 금지).
결과는 submit_enrichment 도구로 제출하세요.`;

export async function enrichPlan(provider: AIProvider, plan: TripPlan): Promise<TripPlan> {
  const now = new Date().toISOString();

  // 1. 항공편 API 대조 (설정된 경우) — 결정적 데이터 우선
  const apiResults = new Map<string, FlightVerification>();
  if (flightApiConfigured()) {
    await Promise.all(
      plan.flights.map(async (f) => {
        const v = await verifyWithFlightApi(f);
        if (v) apiResults.set(f.id, v);
      }),
    );
  }
  const needWebCheck = plan.flights.filter((f) => !apiResults.has(f.id) || apiResults.get(f.id)!.status === "unverified");

  const payload = {
    title: plan.title,
    startDate: plan.startDate,
    endDate: plan.endDate,
    destinations: plan.destinations,
    flights: plan.flights.map((f) => ({
      flightId: f.id,
      flightNumber: f.flightNumber,
      airline: f.airline,
      departure: f.departure,
      arrival: f.arrival,
      apiVerification: apiResults.get(f.id) ?? null,
    })),
    days: plan.days,
  };

  const instructions = [
    plan.flights.length === 0
      ? "항공편이 없습니다. flightChecks, airportGuides 는 빈 배열로 두세요."
      : needWebCheck.length
        ? `flightChecks: 다음 flightId 만 웹 검색으로 대조하세요: ${needWebCheck.map((f) => f.id).join(", ")}`
        : "flightChecks: 항공편 API로 이미 대조했으므로 빈 배열로 두세요.",
    plan.days.length === 0
      ? "사용자 일정이 없으므로 route.days 는 빈 배열로 두세요."
      : "route: 모든 날짜에 대해 추천 경로를 만드세요.",
  ].join("\n");

  const { data, visitedSources } = await runStructured(provider, {
    system: SYSTEM,
    input: [{ type: "text", text: `${instructions}\n\n<trip>\n${JSON.stringify(payload, null, 2)}\n</trip>` }],
    result: {
      name: "submit_enrichment",
      description: "항공편 대조 결과, 공항 안내, 추천 경로를 제출한다.",
      schema: EnrichOutput,
    },
    webSearch: { maxUses: 10 },
    effort: "high",
  });

  const flights = plan.flights.map((f) => {
    let verification: FlightVerification | null = apiResults.get(f.id) ?? null;
    if (!verification || verification.status === "unverified") {
      const c = data.flightChecks.find((x) => x.flightId === f.id);
      if (c) {
        const sources = keepVerifiedSources(c.sources, visitedSources);
        // 확인된 출처 없이 '일치/불일치' 판정은 인정하지 않는다
        const status = sources.length === 0 && c.status !== "unverified" ? "unverified" : c.status;
        verification = {
          status,
          method: "web_search",
          details: status === c.status ? c.details : ["검색 결과에서 근거 출처를 확인하지 못해 일치 여부를 판단하지 않았습니다. 예약 확인서와 항공사 앱으로 확인하세요."],
          sources,
          checkedAt: now,
        };
      } else if (!verification) {
        verification = { status: "unverified", method: "none", details: ["운항 정보를 대조하지 못했습니다."], sources: [], checkedAt: now };
      }
    }
    const guide = (side: "departure" | "arrival") => {
      const g = data.airportGuides.find((x) => x.flightId === f.id && x.side === side);
      if (!g) return null;
      const { flightId: _f, side: _s, ...rest } = g;
      return { ...rest, sources: keepVerifiedSources(g.sources, visitedSources) };
    };
    return { ...f, verification, departureGuide: guide("departure"), arrivalGuide: guide("arrival") };
  });

  return {
    ...plan,
    flights,
    route: {
      days: data.route.days,
      sources: keepVerifiedSources(data.route.sources, visitedSources),
      generatedAt: now,
    },
  };
}
