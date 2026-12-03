import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireOwner } from "@/lib/api";
import { deleteMemo } from "@/lib/repo";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ token: string; memoId: string }> };

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const { token, memoId } = await params;
    const row = await requireOwner(req, token);
    if (z.string().uuid().safeParse(memoId).success) await deleteMemo(row.id, memoId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
