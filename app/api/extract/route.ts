import { NextResponse } from "next/server";
import { extractTrip, extractionToPlan } from "@/lib/ai/extract";
import { resolveProvider, type AIInputPart } from "@/lib/ai/runner";
import { errorResponse, HttpError } from "@/lib/api";
import { readUrl } from "@/lib/fetchUrl";
import { readUrlViaAI } from "@/lib/ai/readPage";

export const runtime = "nodejs";
export const maxDuration = 300;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_FILES = 8;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const form = await req.formData().catch(() => {
      throw new HttpError(400, "요청을 읽지 못했습니다. 파일 용량이 너무 크지 않은지 확인하세요.");
    });
    const text = String(form.get("text") ?? "").trim().slice(0, 60_000);
    const urls = String(form.get("urls") ?? "")
      .split(/\s+/)
      .map((u) => u.trim())
      .filter(Boolean)
      .slice(0, 5);
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length > MAX_FILES) throw new HttpError(400, `파일은 최대 ${MAX_FILES}개까지 올릴 수 있습니다.`);
    if (!text && urls.length === 0 && files.length === 0)
      throw new HttpError(400, "일정표 텍스트, URL, 이미지/PDF 중 하나 이상을 입력하세요.");

    const provider = resolveProvider(String(form.get("provider") ?? "") || null);
    const content: AIInputPart[] = [];
    const warnings: string[] = [];

    for (const f of files) {
      if (f.size > MAX_FILE_BYTES) throw new HttpError(400, `'${f.name}' 파일이 너무 큽니다 (최대 4MB).`);
      const data = Buffer.from(await f.arrayBuffer()).toString("base64");
      if (IMAGE_TYPES.has(f.type)) {
        content.push({ type: "text", text: `[첨부 이미지: ${f.name}]` });
        content.push({ type: "image", mediaType: f.type as "image/jpeg", data });
      } else if (f.type === "application/pdf") {
        content.push({ type: "pdf", data, title: f.name });
      } else {
        throw new HttpError(400, `'${f.name}': 지원하지 않는 파일 형식입니다 (JPG/PNG/WEBP/GIF/PDF).`);
      }
    }

    // 1) 서버가 직접 읽기(내장 데이터 포함) → 2) 실패하면 AI 읽기 도구로 재시도 (열었다는 기록이 있어야 인정)
    const urlResults = await Promise.all(
      urls.map(async (u) => {
        const r = await readUrl(u);
        return !r.ok && r.retryWithAI ? readUrlViaAI(provider, r.url, r.reason) : r;
      }),
    );
    for (const r of urlResults) {
      if (r.ok && r.viaAI) warnings.push(`${r.url}: 서버에서 직접 읽지 못해 AI 읽기 도구로 가져온 내용입니다. 저장 전 원문과 꼭 비교하세요.`);
      if (r.ok && r.embedded) warnings.push(`${r.url}: 화면 글자 대신 페이지에 들어 있는 데이터에서 읽었습니다. 저장 전 원문과 비교하세요.`);
    }
    for (const r of urlResults) {
      if (!r.ok) {
        warnings.push(`URL을 읽지 못해 제외했습니다: ${r.url} — ${r.reason}`);
        continue;
      }
      if (r.contentType === "pdf" && r.pdfBase64) {
        content.push({ type: "pdf", data: r.pdfBase64, title: r.url });
      } else {
        content.push({ type: "text", text: `<page url="${r.url}" title="${r.title ?? ""}">\n${r.text}\n</page>` });
      }
    }
    if (text) content.push({ type: "text", text: `<user_text>\n${text}\n</user_text>` });

    const readable = content.length > 0;
    if (!readable) {
      // 읽을 수 있는 입력이 하나도 없으면 AI를 호출하지 않는다 (추측 생성 방지)
      return NextResponse.json(
        { error: "입력한 URL의 본문을 읽을 수 없습니다. 일정표 화면을 캡처해 이미지로 올리거나, 내용을 복사해 붙여넣어 주세요.", urlResults: strip(urlResults) },
        { status: 422 },
      );
    }

    content.push({ type: "text", text: "위 입력에서 여행 정보를 추출해 submit_extraction 으로 제출하세요." });
    const out = await extractTrip(provider, content);
    if (!out.hasTravelContent) {
      return NextResponse.json(
        { error: `입력에서 여행 일정이나 항공편 정보를 찾지 못했습니다. ${out.notTravelReason ?? ""}`.trim(), urlResults: strip(urlResults) },
        { status: 422 },
      );
    }
    return NextResponse.json({ plan: extractionToPlan(out, warnings), provider, urlResults: strip(urlResults) });
  } catch (err) {
    return errorResponse(err);
  }
}

function strip(rs: Awaited<ReturnType<typeof readUrl>>[]) {
  return rs.map((r) => (r.ok ? { url: r.url, ok: true, via: r.viaAI ? "ai" : r.embedded ? "embedded" : "server" } : { url: r.url, ok: false, reason: r.reason }));
}
