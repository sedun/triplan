import type { z } from "zod";
import { anthropicConfigured, ANTHROPIC_MODEL, runAnthropic } from "./anthropic";
import { AIError, type AIProvider, type RunOptions, type RunResult } from "./common";
import { GEMINI_MODEL, geminiConfigured, runGemini } from "./gemini";

export { AIError, keepVerifiedSources, normUrl } from "./common";
export type { AIInputPart, AIProvider } from "./common";

export const PROVIDER_LABEL: Record<AIProvider, string> = { anthropic: "Claude", gemini: "Gemini" };

/** 키가 설정된 AI 목록. 기본값이 맨 앞 (AI_PROVIDER 로 지정, 없으면 Claude → Gemini 순) */
export function availableProviders(): { id: AIProvider; label: string; model: string }[] {
  const list: { id: AIProvider; label: string; model: string }[] = [];
  if (anthropicConfigured()) list.push({ id: "anthropic", label: "Claude", model: ANTHROPIC_MODEL });
  if (geminiConfigured()) list.push({ id: "gemini", label: "Gemini", model: GEMINI_MODEL });
  const pref = process.env.AI_PROVIDER;
  return list.sort((a, b) => Number(b.id === pref) - Number(a.id === pref));
}

/** 요청한 AI가 설정돼 있지 않으면 다른 AI로 몰래 바꾸지 않고 에러를 낸다 */
export function resolveProvider(requested?: string | null): AIProvider {
  const list = availableProviders();
  if (requested) {
    if (requested !== "anthropic" && requested !== "gemini") throw new AIError("bad_request", `알 수 없는 AI입니다: ${requested}`, 400);
    if (!list.some((p) => p.id === requested))
      throw new AIError("config", `서버에 ${PROVIDER_LABEL[requested]} API 키가 설정되지 않았습니다.`, 503);
    return requested;
  }
  if (!list.length)
    throw new AIError("config", "서버에 AI API 키(ANTHROPIC_API_KEY 또는 GEMINI_API_KEY)가 설정되지 않아 AI 기능을 사용할 수 없습니다.", 503);
  return list[0].id;
}

export function runStructured<T extends z.ZodType>(
  provider: AIProvider,
  opts: RunOptions<T>,
): Promise<RunResult<z.infer<T>>> {
  return provider === "gemini" ? runGemini(opts) : runAnthropic(opts);
}
