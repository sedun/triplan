import { ApiError, GoogleGenAI, ThinkingLevel, UrlRetrievalStatus, type Content, type GenerateContentResponse, type Part, type Tool } from "@google/genai";
import { z } from "zod";
import type { SourceRef } from "@/lib/types";
import { AIError, zodIssues, type AIInputPart, type RunOptions, type RunResult } from "./common";

export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
export const geminiConfigured = () => Boolean(process.env.GEMINI_API_KEY);

let client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
  if (!geminiConfigured()) {
    throw new AIError("config", "서버에 GEMINI_API_KEY가 설정되지 않아 Gemini를 사용할 수 없습니다.", 503);
  }
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY!, httpOptions: { timeout: 280_000 } });
  return client;
}

const LEVEL = { low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH } as const;

const JSON_NOTE = `

[응답 형식] 이 환경에서는 도구 호출 대신, 지정된 JSON 스키마에 맞는 JSON 하나로 바로 응답합니다.
위 지시의 "…도구로 제출하세요"는 이 JSON 응답을 뜻합니다.`;

function toParts(input: AIInputPart[]): Part[] {
  return input.map((p): Part => {
    if (p.type === "text") return { text: p.text };
    if (p.type === "image") return { inlineData: { mimeType: p.mediaType, data: p.data } };
    return { inlineData: { mimeType: "application/pdf", data: p.data } };
  });
}

function toAIError(err: unknown, stage: "search" | "generate" = "generate"): AIError {
  if (err instanceof AIError) return err;
  console.error("[gemini]", err);
  if (err instanceof ApiError) {
    const s = err.status;
    if (s === 401 || s === 403) return new AIError("auth", "Gemini API 인증에 실패했습니다. 서버의 GEMINI_API_KEY를 확인하세요.", 503);
    if (s === 429)
      return stage === "search"
        ? new AIError("rate_limit", "Gemini의 Google 검색 그라운딩 한도를 초과했습니다. 무료 등급 키는 검색 사용이 제한될 수 있으니 Google AI Studio에서 결제(유료 등급)를 켜거나 Claude를 사용하세요.", 429)
        : new AIError("rate_limit", "Gemini 요청 한도를 초과했습니다. 잠시 후 다시 시도하거나 Google AI Studio에서 한도·결제 상태를 확인하세요.", 429);
    if (s === 400 || s === 404) return new AIError("bad_request", `Gemini 요청이 거부되었습니다: ${err.message}`, 400);
    if (s >= 500)
      return new AIError("overloaded", `Gemini(${GEMINI_MODEL})가 일시적으로 과부하 상태입니다. 잠시 후 다시 시도하거나 다른 모델/AI를 사용하세요.`, 503);
    return new AIError("api", `Gemini API 오류 (${s}): ${err.message}`, 502);
  }
  const e = err as Error;
  if (e?.name === "AbortError" || e?.name === "TimeoutError" || /fetch failed|ECONN|ETIMEDOUT/i.test(e?.message ?? ""))
    return new AIError("network", "Gemini 서비스에 연결하지 못했습니다(네트워크/시간 초과).", 504);
  return new AIError("api", `Gemini 처리 중 알 수 없는 오류: ${e?.message ?? String(err)}`, 500);
}

/** 차단·잘림 등 정상 종료가 아닌 응답을 에러로 바꾼다 */
function checkFinish(res: GenerateContentResponse) {
  const block = res.promptFeedback?.blockReason;
  if (block) throw new AIError("refusal", `Gemini가 입력을 처리하지 않았습니다 (${block}). 입력 내용을 확인하세요.`, 422);
  const reason = res.candidates?.[0]?.finishReason;
  if (!res.candidates?.length) throw new AIError("bad_output", "Gemini가 응답을 생성하지 않았습니다. 다시 시도하세요.", 502);
  if (reason === "MAX_TOKENS") throw new AIError("bad_output", "입력이 너무 길어 Gemini 응답이 잘렸습니다. 입력을 나눠서 시도하세요.", 422);
  if (reason && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(reason))
    throw new AIError("refusal", `Gemini가 응답을 중단했습니다 (${reason}). 입력 내용을 확인 후 다시 시도하세요.`, 422);
}

async function call(fn: () => Promise<GenerateContentResponse>, stage: "search" | "generate" = "generate"): Promise<GenerateContentResponse> {
  // 일시적 과부하(5xx, 예: 503 "high demand")는 간격을 늘려 최대 3번 재시도
  const waits = [2000, 5000, 10000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt < waits.length && err instanceof ApiError && err.status >= 500) {
        await new Promise((r) => setTimeout(r, waits[attempt]));
        continue;
      }
      throw toAIError(err, stage);
    }
  }
}

/**
 * Gemini 실행.
 * 검색 그라운딩이 필요하면 두 단계로 나눈다:
 *  1) googleSearch 도구로 조사 → 텍스트 메모 + groundingMetadata 의 실제 출처 수집
 *  2) 조사 결과만 근거로 JSON 스키마 출력 (출처는 [S번호]로만 인용 → 실제 출처로 치환)
 * 출처는 Google이 돌려준 것만 쓰이므로, 모델이 URL을 지어낼 수 없다.
 */
export async function runGemini<T extends z.ZodType>(opts: RunOptions<T>): Promise<RunResult<z.infer<T>>> {
  const ai = getClient();
  const thinking = { thinkingLevel: LEVEL[opts.effort ?? "high"] };
  const userParts = toParts(opts.input);
  let sources: SourceRef[] = [];
  const extraParts: Part[] = [];
  const fetchedUrls: string[] = [];

  if (opts.webSearch || opts.urlFetch) {
    const tools: Tool[] = [];
    if (opts.webSearch) tools.push({ googleSearch: {} });
    if (opts.urlFetch) tools.push({ urlContext: {} });
    const research = await call(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: "user", parts: userParts }],
        config: {
          systemInstruction:
            opts.system +
            `

[지금은 조사 단계입니다] Google 검색으로 ${opts.urlFetch ? "입력에 있는 URL 페이지를 직접 열어 읽고, " : ""}위 작업에 필요한 사실을 확인하고, 확인한 사실만 한국어 메모로 정리하세요.
각 사실에 근거가 된 사이트를 함께 적고, 확인하지 못한 것은 '확인 못 함'이라고 쓰세요. JSON은 아직 만들지 마세요.`,
          tools,
          thinkingConfig: thinking,
          maxOutputTokens: 32768,
        },
      }),
      "search",
    );
    checkFinish(research);
    const seen = new Map<string, SourceRef>();
    for (const c of research.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
      const w = c.web;
      if (w?.uri && !seen.has(w.uri)) seen.set(w.uri, { title: w.title || w.domain || w.uri, url: w.uri });
    }
    for (const m of research.candidates?.[0]?.urlContextMetadata?.urlMetadata ?? []) {
      if (m.retrievedUrl && m.urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_SUCCESS) {
        fetchedUrls.push(m.retrievedUrl);
        if (!seen.has(m.retrievedUrl)) seen.set(m.retrievedUrl, { title: m.retrievedUrl, url: m.retrievedUrl });
      }
    }
    sources = [...seen.values()];
    const list = sources.map((s, i) => `S${i + 1}: ${s.title}`).join("\n") || "(검색 출처 없음)";
    extraParts.push({
      text: `<research>\n${research.text ?? ""}\n</research>\n<sources>\n${list}\n</sources>\n` +
        `출처(sources) 배열에는 위 목록에 있는 것만 넣고, url 에는 "S1" 처럼 번호만, title 에는 사이트 이름을 적으세요. 목록에 없으면 빈 배열로 두세요. ` +
        `조사 결과에 근거가 없는 내용을 사실처럼 쓰지 마세요.`,
    });
  }

  const schema = z.toJSONSchema(opts.result.schema, { target: "draft-7" }) as Record<string, unknown>;
  delete schema.$schema;
  const contents: Content[] = [{ role: "user", parts: [...userParts, ...extraParts] }];

  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await call(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents,
        config: {
          systemInstruction: opts.system + JSON_NOTE,
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          thinkingConfig: thinking,
          maxOutputTokens: 65536,
        },
      }),
    );
    checkFinish(res);
    const text = res.text ?? "";
    let json: unknown;
    let problem: string;
    try {
      json = JSON.parse(text);
      const parsed = opts.result.schema.safeParse(resolveSourceIds(json, sources));
      if (parsed.success) return { data: parsed.data, visitedSources: sources, fetchedUrls, provider: "gemini", model: GEMINI_MODEL };
      problem = zodIssues(parsed.error);
    } catch {
      problem = "JSON 형식이 아닙니다.";
    }
    contents.push({ role: "model", parts: [{ text }] });
    contents.push({ role: "user", parts: [{ text: `응답이 스키마와 맞지 않습니다. 아래를 고쳐 JSON 전체를 다시 보내세요.\n${problem}` }] });
  }
  throw new AIError("bad_output", "Gemini가 올바른 형식의 결과를 내지 못했습니다. 다시 시도하세요.", 502);
}

/** 결과 JSON 안의 {title, url:"S3"} 를 실제 검색 출처로 바꾼다. 목록에 없는 번호·임의 URL은 제거. */
function resolveSourceIds(v: unknown, sources: SourceRef[]): unknown {
  if (Array.isArray(v)) {
    const isSourceList = v.length > 0 && v.every((x) => x && typeof x === "object" && "url" in x && "title" in x && Object.keys(x).length === 2);
    if (isSourceList) {
      return v
        .map((x) => {
          const m = String((x as SourceRef).url).trim().match(/^\[?S(\d+)\]?$/i);
          return m ? sources[Number(m[1]) - 1] : undefined;
        })
        .filter((x): x is SourceRef => Boolean(x));
    }
    return v.map((x) => resolveSourceIds(x, sources));
  }
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveSourceIds(x, sources)]));
  }
  return v;
}
