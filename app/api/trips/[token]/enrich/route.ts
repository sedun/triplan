import { NextResponse } from "next/server";
import { enrichPlan } from "@/lib/ai/enrich";
import { flightApiConfigured, verifyWithFlightApi } from "@/lib/flights/provider";
import { availableProviders, resolveProvider } from "@/lib/ai/runner";
import { errorResponse, HttpError, requireOwner } from "@/lib/api";
import { setAiProvider, finishJob, getTripRow, tryStartJob, updatePlan } from "@/lib/repo";
import type { Flight, TripPlan } from "@/lib/types";

const availableIds = () => availableProviders().map((p) => p.id as string);

export const runtime = "nodejs";
export const maxDuration = 300;
type Ctx = { params: Promise<{ token: string }> };

const flightKey = (f: Flight) =>
  JSON.stringify([f.flightNumber, f.departure.airportIata, f.departure.localDateTime, f.departure.timeAsWritten, f.departure.terminal,
    f.arrival.airportIata, f.arrival.localDateTime, f.arrival.timeAsWritten, f.arrival.terminal]);

export async function POST(req: Request, { params }: Ctx) {
  let tripId: string | null = null; // 작업을 실제로 시작한 경우에만 설정
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    // AI 키가 하나도 없으면 항공편 조회 API 대조만 한다 (경로·공항 안내는 AI 필요)
    const noAI = availableIds().length === 0;
    if (noAI && !flightApiConfigured())
      throw new HttpError(503, "AI 키와 항공편 조회 API 키가 모두 없어 자동 생성할 수 없습니다. 일정·항공 정보는 직접 확인하세요.");
    // ?provider= 로 고르면 그 AI, 아니면 이 여행에 저장된 AI, 그것도 없거나 키가 빠졌으면 기본 AI
    const requested = new URL(req.url).searchParams.get("provider");
    const provider = noAI
      ? null
      : requested
        ? resolveProvider(requested)
        : resolveProvider(row.ai_provider && availableIds().includes(row.ai_provider) ? row.ai_provider : null);
    if (provider) await setAiProvider(row.id, provider);
    if (!(await tryStartJob(row.id, "enrich"))) throw new HttpError(409, "이미 경로·항공 정보를 생성하는 중입니다.");
    tripId = row.id;

    const enriched = provider ? await enrichPlan(provider, row.plan) : await verifyFlightsOnly(row.plan);

    // 생성 도중 사용자가 계획을 고쳤을 수 있으므로 최신 계획에 병합한다.
    // 항공편 내용이 바뀐 경우 그 편의 대조 결과는 버린다(오래된 대조 결과로 덮어쓰지 않기 위해).
    const latest = (await getTripRow(token))!.plan;
    const byId = new Map(enriched.flights.map((f) => [f.id, f]));
    const merged: TripPlan = {
      ...latest,
      route: enriched.route ?? latest.route,
      flights: latest.flights.map((f) => {
        const e = byId.get(f.id);
        if (!e || flightKey(e) !== flightKey(f)) return f;
        return { ...f, verification: e.verification, departureGuide: e.departureGuide, arrivalGuide: e.arrivalGuide };
      }),
    };
    await updatePlan(row.id, merged);
    await finishJob(row.id, "enrich", null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (tripId) {
      await finishJob(tripId, "enrich", (err as Error).message || "경로·항공 정보 생성 실패").catch(() => {});
    }
    return errorResponse(err);
  }
}

async function verifyFlightsOnly(plan: TripPlan): Promise<TripPlan> {
  const flights = await Promise.all(plan.flights.map(async (f) => ({ ...f, verification: (await verifyWithFlightApi(f)) ?? f.verification })));
  return { ...plan, flights, route: null };
}
