import { NextResponse } from "next/server";
import { generateChecklist } from "@/lib/ai/checklist";
import { availableProviders, resolveProvider } from "@/lib/ai/runner";
import { errorResponse, HttpError, requireOwner } from "@/lib/api";
import { setAiProvider, finishJob, loadState, saveGeneratedChecklist, tryStartJob } from "@/lib/repo";

const availableIds = () => availableProviders().map((p) => p.id as string);

export const runtime = "nodejs";
export const maxDuration = 300;
type Ctx = { params: Promise<{ token: string }> };

/** 동승자·여행지 기반 체크리스트 (재)생성 */
export async function POST(req: Request, { params }: Ctx) {
  let tripId: string | null = null;
  try {
    const { token } = await params;
    const row = await requireOwner(req, token);
    const state = await loadState(row);
    if (state.travelers.length === 0) throw new HttpError(400, "동승자를 한 명 이상 등록하세요.");
    tripId = row.id;
    // ?provider= 로 고르면 그 AI, 아니면 이 여행에 저장된 AI, 그것도 없거나 키가 빠졌으면 기본 AI
    const requested = new URL(req.url).searchParams.get("provider");
    const provider = requested
      ? resolveProvider(requested)
      : resolveProvider(row.ai_provider && availableIds().includes(row.ai_provider) ? row.ai_provider : null);
    await setAiProvider(row.id, provider);
    if (!(await tryStartJob(row.id, "checklist"))) throw new HttpError(409, "이미 체크리스트를 생성하는 중입니다.");
    const { meta, items } = await generateChecklist(provider, state.plan, state.travelers);
    await saveGeneratedChecklist(row.id, meta, items);
    await finishJob(row.id, "checklist", null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (tripId && !(err instanceof HttpError && err.status === 409)) {
      await finishJob(tripId, "checklist", (err as Error).message || "체크리스트 생성 실패").catch(() => {});
    }
    return errorResponse(err);
  }
}
