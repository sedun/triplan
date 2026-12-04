import { NextResponse } from "next/server";
import { availableProviders } from "@/lib/ai/runner";
import { flightApiConfigured } from "@/lib/flights/provider";
import { mapsConfigured } from "@/lib/maps";
import { publicPartners } from "@/lib/partners";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 클라이언트에 사용 가능한 AI 목록만 알려준다 (키 값은 절대 노출하지 않음) */
export function GET() {
  return NextResponse.json({ providers: availableProviders(), flightApi: flightApiConfigured(), maps: mapsConfigured(), partners: publicPartners() });
}
