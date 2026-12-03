import { NextResponse } from "next/server";
import { errorResponse, HttpError } from "@/lib/api";
import { readUrl } from "@/lib/fetchUrl";
import { buildExtractPrompt, newRequestId } from "@/lib/manual";

export const runtime = "nodejs";

/** Gemini 웹에 붙여넣을 추출 프롬프트 생성 (AI 호출 없음) */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { text?: string; urls?: string; hasAttachments?: boolean };
    const text = String(body.text ?? "").trim().slice(0, 60_000);
    const urls = String(body.urls ?? "").split(/\s+/).filter(Boolean).slice(0, 5);
    if (!text && !urls.length && !body.hasAttachments)
      throw new HttpError(400, "일정표 텍스트나 URL을 입력하거나, Gemini에 첨부할 이미지가 있다고 표시하세요.");

    const results = await Promise.all(urls.map(readUrl));
    const inputs: string[] = [];
    const warnings: string[] = [];
    for (const r of results) {
      if (!r.ok) warnings.push(`URL을 읽지 못해 제외했습니다: ${r.url} — ${r.reason}`);
      else if (r.contentType === "pdf") warnings.push(`PDF 링크는 Gemini에 직접 첨부해 주세요: ${r.url}`);
      else inputs.push(`<page url="${r.url}">\n${r.text.slice(0, 40_000)}\n</page>`);
    }
    if (text) inputs.push(`<user_text>\n${text}\n</user_text>`);
    if (!inputs.length && !body.hasAttachments)
      return NextResponse.json({ error: "입력한 URL의 본문을 읽을 수 없습니다. 일정표 화면을 캡처해 Gemini에 첨부하거나, 내용을 복사해 붙여넣어 주세요.", warnings }, { status: 422 });

    const requestId = newRequestId();
    return NextResponse.json({ requestId, prompt: buildExtractPrompt(requestId, inputs), warnings });
  } catch (err) {
    return errorResponse(err);
  }
}
