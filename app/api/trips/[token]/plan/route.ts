import { NextResponse } from "next/server";
import { generateProposal, PlanInputError } from "@/lib/ai/planner";
import { availableProviders, resolveProvider } from "@/lib/ai/runner";
import { errorResponse, HttpError, requireOwner } from "@/lib/api";
import { finishJob, getTripRow, loadState, setAiProvider, tryStartJob, updatePlan } from "@/lib/repo";

export const runtime = "nodejs";
export const maxDuration = 300;
type Ctx = { params: Promise<{ token: string }> };

/** 가족 조건에 맞춘 AI 일정안 생성 → plan.proposal 에 저장 (적용은 사용자가 확인 후) */
export async function POST(req: Request, { params }: Ctx) {
  let tripId: string | null = null;
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    if (!row.plan.family) throw new HttpError(400, "먼저 가족 여행 조건을 저장하세요.");
    const requested = new URL(req.url).searchParams.get("provider");
    const ids = availableProviders().map((p) => p.id as string);
    const provider = resolveProvider(requested || (row.ai_provider && ids.includes(row.ai_provider) ? row.ai_provider : null));
    const state = await loadState(row);
    if (!row.plan.startDate || !row.plan.endDate)
      throw new HttpError(400, "여행 시작일과 종료일이 있어야 일정을 짤 수 있습니다. ‘일정·항공 수정’에서 날짜를 입력하세요.");
    if (state.travelers.length === 0) throw new HttpError(400, "동승자를 한 명 이상 등록하세요.");

    await setAiProvider(row.id, provider);
    if (!(await tryStartJob(row.id, "plan"))) throw new HttpError(409, "이미 일정을 만드는 중입니다.");
    tripId = row.id;

    const proposal = await generateProposal(provider, row.plan, state.travelers, row.plan.family);
    // 생성 중 사용자가 계획을 고쳤을 수 있으므로 최신 계획에 제안만 붙인다
    const latest = (await getTripRow(token))!.plan;
    await updatePlan(row.id, { ...latest, proposal });
    await finishJob(row.id, "plan", null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (tripId) await finishJob(tripId, "plan", (err as Error).message || "일정 생성 실패").catch(() => {});
    if (err instanceof PlanInputError) return errorResponse(new HttpError(400, err.message));
    return errorResponse(err);
  }
}
