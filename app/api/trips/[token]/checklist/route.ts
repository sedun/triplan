import { NextResponse } from "next/server";
import { generateChecklist } from "@/lib/ai/checklist";
import { availableProviders, resolveProvider } from "@/lib/ai/runner";
import { errorResponse, HttpError, requireOwner } from "@/lib/api";
import { finishJob, loadState, saveGeneratedChecklist, setAiProvider, tryStartJob } from "@/lib/repo";
import { ruleChecklist } from "@/lib/rules/checklist";

const availableIds = () => availableProviders().map((p) => p.id as string);

export const runtime = "nodejs";
export const maxDuration = 300;
type Ctx = { params: Promise<{ token: string }> };

/**
 * 체크리스트 (재)생성
 *  ?mode=rules  → AI 없이 여행지 정보표·날씨·연령 규칙으로 생성
 *  그 외        → AI 생성 (?provider= 로 AI 지정 가능)
 */
export async function POST(req: Request, { params }: Ctx) {
  let tripId: string | null = null;
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    const state = await loadState(row);
    if (state.travelers.length === 0) throw new HttpError(400, "동승자를 한 명 이상 등록하세요.");
    const url = new URL(req.url);
    const rules = url.searchParams.get("mode") === "rules";

    let provider = null;
    if (!rules) {
      const requested = url.searchParams.get("provider");
      provider = requested
        ? resolveProvider(requested)
        : resolveProvider(row.ai_provider && availableIds().includes(row.ai_provider) ? row.ai_provider : null);
    }
    tripId = row.id;
    if (!(await tryStartJob(row.id, "checklist"))) throw new HttpError(409, "이미 체크리스트를 생성하는 중입니다.");
    if (provider) {
      await setAiProvider(row.id, provider);
      const { meta, items } = await generateChecklist(provider, state.plan, state.travelers);
      await saveGeneratedChecklist(row.id, meta, items, "ai");
    } else {
      const { meta, items } = await ruleChecklist(state.plan, state.travelers);
      await saveGeneratedChecklist(row.id, meta, items, "rule");
    }
    await finishJob(row.id, "checklist", null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (tripId && !(err instanceof HttpError && err.status === 409)) {
      await finishJob(tripId, "checklist", (err as Error).message || "체크리스트 생성 실패").catch(() => {});
    }
    return errorResponse(err);
  }
}
