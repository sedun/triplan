import type { z } from "zod";
import type { SourceRef } from "@/lib/types";

export type AIProvider = "anthropic" | "gemini";

/** 공급자 중립 입력 */
export type AIInputPart =
  | { type: "text"; text: string }
  | { type: "image"; mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string }
  | { type: "pdf"; data: string; title?: string };

export type AIErrorCode =
  | "config"
  | "auth"
  | "rate_limit"
  | "overloaded"
  | "refusal"
  | "bad_output"
  | "bad_request"
  | "network"
  | "api";

/** AI 호출 실패. 데모 데이터로 대체하지 않고 이 에러를 그대로 사용자에게 전달한다. */
export class AIError extends Error {
  constructor(
    public code: AIErrorCode,
    message: string,
    public httpStatus = 502,
  ) {
    super(message);
  }
}

export type RunOptions<T extends z.ZodType> = {
  system: string;
  input: AIInputPart[];
  /** 결과 이름·설명·스키마 */
  result: { name: string; description: string; schema: T };
  /** 검색 그라운딩 사용 여부 */
  webSearch?: { maxUses: number };
  /** 입력에 있는 URL을 AI 쪽 도구(Claude web_fetch / Gemini URL context)로 직접 읽게 할지 */
  urlFetch?: boolean;
  effort?: "low" | "medium" | "high";
};

export type RunResult<T> = {
  data: T;
  /** 모델이 실제로 검색/열람한 출처 (출처 검증용) */
  visitedSources: SourceRef[];
  /** AI가 실제로 본문을 읽어온 URL (urlFetch 결과 확인용) */
  fetchedUrls: string[];
  provider: AIProvider;
  model: string;
};

export function normUrl(u: string): string {
  try {
    const x = new URL(u);
    x.hash = "";
    return (x.origin + x.pathname).replace(/\/+$/, "") + x.search;
  } catch {
    return u.trim();
  }
}

/**
 * 모델이 출력에 적은 출처 중 실제로 검색/열람한 것만 남긴다 (존재하지 않는 출처를 지어내는 것을 차단).
 */
export function keepVerifiedSources(cited: SourceRef[], visited: SourceRef[]): SourceRef[] {
  const map = new Map(visited.map((s) => [normUrl(s.url), s]));
  const out = new Map<string, SourceRef>();
  for (const c of cited) {
    const hit = map.get(normUrl(c.url));
    if (hit) out.set(normUrl(hit.url), { title: hit.title || c.title, url: hit.url });
  }
  return [...out.values()];
}

export function zodIssues(err: z.ZodError): string {
  return err.issues
    .slice(0, 15)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}
