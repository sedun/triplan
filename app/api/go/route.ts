import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { buildPartnerUrl, partners } from "@/lib/partners";
import { BOOKING_KINDS } from "@/lib/types";

export const runtime = "nodejs";

/** 예약 연계 링크: 클릭을 기록하고 서버 설정으로 만든 파트너 URL로 보낸다 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const p = partners().find((x) => x.id === q.get("p"));
  const kind = q.get("kind") as (typeof BOOKING_KINDS)[number];
  const query = (q.get("q") ?? "").slice(0, 200);
  if (!p || !BOOKING_KINDS.includes(kind) || !p.kinds.includes(kind) || !query)
    return NextResponse.json({ error: "알 수 없는 링크입니다." }, { status: 400 });
  const url = buildPartnerUrl(p, {
    kind,
    query,
    city: q.get("city")?.slice(0, 80) ?? null,
    country: q.get("cc")?.slice(0, 2) ?? null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(q.get("date") ?? "") ? q.get("date") : null,
  });
  const token = q.get("t");
  // 기록 실패가 이동을 막지 않게 한다
  await db()`
    insert into partner_clicks (trip_id, partner_id, kind, query)
    values ((select id from trips where share_token = ${token ?? ""}), ${p.id}, ${kind}, ${query})`.catch((e) => console.error("[go]", e));
  return NextResponse.redirect(url, 302);
}
