import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, requireTrip } from "@/lib/api";
import { db } from "@/lib/db";
import { deleteItem, isOwner, setChecked } from "@/lib/repo";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ token: string; itemId: string }> };

/** 체크 상태 변경 — 링크를 가진 동승자 누구나 */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const { token, itemId } = await params;
    const row = await requireTrip(token);
    const { checked } = z.object({ checked: z.boolean() }).parse(await req.json());
    if (!z.string().uuid().safeParse(itemId).success || !(await setChecked(row.id, itemId, checked)))
      throw new HttpError(404, "항목을 찾을 수 없습니다.");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

/** 삭제 — 직접 추가한 항목은 누구나, AI 생성 항목은 편집 권한자만 */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const { token, itemId } = await params;
    const row = await requireTrip(token);
    if (!z.string().uuid().safeParse(itemId).success) throw new HttpError(404, "항목을 찾을 수 없습니다.");
    const [item] = await db()<{ source: string }[]>`select source from checklist_items where id = ${itemId} and trip_id = ${row.id}`;
    if (!item) return NextResponse.json({ ok: true });
    if (item.source !== "user" && !isOwner(row, req.headers.get("x-owner-key")))
      throw new HttpError(403, "AI가 만든 항목은 여행을 만든 사람만 삭제할 수 있습니다.");
    await deleteItem(row.id, itemId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
