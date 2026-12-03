import { NextResponse } from "next/server";
import { z } from "zod";
import { extractionToPlan } from "@/lib/ai/extract";
import { errorResponse } from "@/lib/api";
import { parsePasted } from "@/lib/manual";

export const runtime = "nodejs";

const Body = z.object({
  requestId: z.string().regex(/^TP-[0-9A-F]{8}$/),
  text: z.string().min(1).max(400_000),
  warnings: z.array(z.string()).max(20).default([]),
});

/** Gemini 웹 답변을 검증해 여행 계획으로 변환 */
export async function POST(req: Request) {
  try {
    const { requestId, text, warnings } = Body.parse(await req.json());
    const r = parsePasted(text, requestId);
    if (!r.ok) return NextResponse.json({ error: r.error, fixPrompt: r.fixPrompt }, { status: 422 });
    if (!r.data.hasTravelContent)
      return NextResponse.json({ error: `Gemini가 입력에서 여행 정보를 찾지 못했습니다. ${r.data.notTravelReason ?? ""}`.trim(), fixPrompt: null }, { status: 422 });
    return NextResponse.json({
      plan: extractionToPlan(r.data, [...warnings, "Gemini 웹 답변으로 만든 결과입니다. 원문과 꼭 대조해 확인하세요."]),
    });
  } catch (err) {
    return errorResponse(err);
  }
}
