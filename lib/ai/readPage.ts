import { z } from "zod";
import { normUrl, runStructured, type AIProvider } from "./runner";
import type { UrlReadResult } from "@/lib/fetchUrl";

const PageOutput = z.object({
  readable: z.boolean().describe("페이지 본문을 실제로 열어 읽었는지. 못 읽었거나 로그인·차단 화면이면 false"),
  reason: z.string().nullable().describe("읽지 못한 이유 (readable=false일 때)"),
  title: z.string().nullable(),
  content: z
    .string()
    .describe("페이지에 적힌 여행 관련 내용(일정·항공편·숙소·시간·장소)을 원문 그대로 옮겨 적은 것. 요약·보완·추측 금지"),
});

const SYSTEM = `당신은 웹페이지를 읽어 원문을 그대로 옮겨 적는 도구입니다.
- web_fetch(또는 URL 읽기 도구)로 주어진 URL을 직접 여세요.
- 페이지에 실제로 적힌 여행 관련 내용(날짜, 일정, 항공편, 시간, 공항, 숙소, 장소, 포함/불포함 사항)만 원문 그대로 옮깁니다.
- 페이지를 열지 못했거나, 로그인·보안 확인·빈 화면이면 readable=false 로 답하고 content 는 빈 문자열로 둡니다.
- URL 주소나 사이트 이름에서 내용을 짐작해 쓰는 것은 금지입니다.
결과는 submit_page 도구로 제출하세요.`;

/**
 * 서버가 직접 못 읽은 URL을 AI 쪽 읽기 도구로 다시 읽는다.
 * AI가 실제로 그 페이지를 열었다는 기록(도구 결과 메타데이터)이 없으면 결과를 버린다 → 추측 방지.
 */
export async function readUrlViaAI(provider: AIProvider, url: string, serverReason: string): Promise<UrlReadResult> {
  try {
    const { data, fetchedUrls } = await runStructured(provider, {
      system: SYSTEM,
      input: [{ type: "text", text: `다음 URL을 열어 내용을 옮겨 적으세요: ${url}` }],
      result: { name: "submit_page", description: "페이지에서 읽은 원문을 제출한다.", schema: PageOutput },
      urlFetch: true,
      effort: "low",
    });
    const host = (u: string) => {
      try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
    };
    const opened = fetchedUrls.some((f) => normUrl(f) === normUrl(url) || host(f) === host(url));
    if (!opened || !data.readable || data.content.trim().length < 100) {
      return { url, ok: false, reason: `${serverReason} (AI 읽기 도구로도 본문을 확인하지 못했습니다${data.reason ? `: ${data.reason}` : ""})` };
    }
    return { url, ok: true, title: data.title, text: data.content.slice(0, 120_000), contentType: "text", viaAI: true };
  } catch (err) {
    return { url, ok: false, reason: `${serverReason} (AI 읽기 재시도 실패: ${(err as Error).message})` };
  }
}
