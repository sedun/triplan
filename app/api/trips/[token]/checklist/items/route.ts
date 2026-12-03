import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireTrip } from "@/lib/api";
import { addUserItem } from "@/lib/repo";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ token: string }> };

const Body = z.object({
  id: z.string().uuid(),
  travelerId: z.string().uuid().nullable(),
  category: z.string().trim().min(1).max(30),
  label: z.string().trim().min(1).max(100),
});

/** 링크를 가진 동승자 누구나 준비물 항목을 추가할 수 있다 */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const { token } = await params;
    const row = await requireTrip(token);
    await addUserItem(row.id, Body.parse(await req.json()));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
