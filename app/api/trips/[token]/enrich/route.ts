import { NextResponse } from "next/server";
import { enrichPlan } from "@/lib/ai/enrich";
import { errorResponse, HttpError, requireOwner } from "@/lib/api";
import { finishJob, getTripRow, tryStartJob, updatePlan } from "@/lib/repo";
import type { Flight, TripPlan } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;
type Ctx = { params: Promise<{ token: string }> };

const flightKey = (f: Flight) =>
  JSON.stringify([f.flightNumber, f.departure.airportIata, f.departure.localDateTime, f.departure.timeAsWritten, f.departure.terminal,
    f.arrival.airportIata, f.arrival.localDateTime, f.arrival.timeAsWritten, f.arrival.terminal]);

export async function POST(req: Request, { params }: Ctx) {
  let tripId: string | null = null;
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    tripId = row.id;
    if (!(await tryStartJob(row.id, "enrich"))) throw new HttpError(409, "이미 경로·항공 정보를 생성하는 중입니다.");

    const enriched = await enrichPlan(row.plan);

    // 생성 도중 사용자가 계획을 고쳤을 수 있으므로 최신 계획에 병합한다.
    // 항공편 내용이 바뀐 경우 그 편의 대조 결과는 버린다(오래된 대조 결과로 덮어쓰지 않기 위해).
    const latest = (await getTripRow(token))!.plan;
    const byId = new Map(enriched.flights.map((f) => [f.id, f]));
    const merged: TripPlan = {
      ...latest,
      route: enriched.route,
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
    if (tripId && !(err instanceof HttpError && err.status === 409)) {
      await finishJob(tripId, "enrich", (err as Error).message || "경로·항공 정보 생성 실패").catch(() => {});
    }
    return errorResponse(err);
  }
}
