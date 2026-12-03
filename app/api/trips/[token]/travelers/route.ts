import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireOwner } from "@/lib/api";
import { replaceTravelers } from "@/lib/repo";
import { Traveler } from "@/lib/types";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ token: string }> };

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    const { travelers } = z.object({ travelers: z.array(Traveler).max(30) }).parse(await req.json());
    await replaceTravelers(row.id, travelers);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
