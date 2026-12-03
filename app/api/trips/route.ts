import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { createTrip } from "@/lib/repo";
import { TripPlan } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const plan = TripPlan.parse(body.plan);
    const { shareToken, ownerKey } = await createTrip(plan);
    return NextResponse.json({ shareToken, ownerKey }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
