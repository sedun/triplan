import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireOwner } from "@/lib/api";
import { upsertMemo } from "@/lib/repo";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ token: string }> };

const Body = z.object({
  id: z.string().uuid(),
  dayNumber: z.number().int(),
  afterItemId: z.string().max(64).nullable(),
  content: z.string().trim().min(1).max(2000),
});

export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    await upsertMemo(row.id, Body.parse(await req.json()));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
