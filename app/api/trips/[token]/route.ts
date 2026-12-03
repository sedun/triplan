import { NextResponse } from "next/server";
import { errorResponse, requireOwner, requireTrip } from "@/lib/api";
import { isOwner, loadState, updatePlan } from "@/lib/repo";
import { TripPlan } from "@/lib/types";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ token: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const { token } = await params;
    const row = await requireTrip(token);
    const since = new URL(req.url).searchParams.get("rev");
    // 변경이 없으면 본문 없이 응답 (모바일 폴링 비용 절감)
    if (since && Number(since) === Number(row.rev)) return new NextResponse(null, { status: 204 });
    const state = await loadState(row);
    return NextResponse.json(
      { ...state, isOwner: isOwner(row, req.headers.get("x-owner-key")) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    const body = await req.json();
    const plan = TripPlan.parse(body.plan);
    await updatePlan(row.id, plan);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
