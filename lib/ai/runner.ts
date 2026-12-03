import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaContentBlockParam,
  BetaMessageParam,
  BetaToolUnion,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import type { SourceRef } from "@/lib/types";

export const MODEL = process.env.TRIPLAN_MODEL || "claude-opus-5-5";

// 서버측 refusal fallback을 지원하는 모델 (그 외 모델이면 파라미터를 보내지 않는다)
const FALLBACK_MODELS = new Set([
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-sonnet-5-5",
]);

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

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new AIError("config", "서버에 ANTHROPIC_API_KEY가 설정되지 않아 AI 기능을 사용할 수 없습니다.", 503);
  }
  client ??= new Anthropic({ maxRetries: 2, timeout: 280_000 });
  return client;
}

function toAIError(err: unknown): AIError {
  if (err instanceof AIError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError)
    return new AIError("auth", "AI API 인증에 실패했습니다. 서버의 API 키를 확인하세요.", 503);
  if (err instanceof Anthropic.RateLimitError)
    return new AIError("rate_limit", "AI 요청 한도를 초과했습니다. 잠시 후 다시 시도하세요.", 429);
  if (err instanceof Anthropic.BadRequestError)
    return new AIError("bad_request", `AI 요청이 거부되었습니다: ${err.message}`, 400);
  if (err instanceof Anthropic.InternalServerError)
    return new AIError("overloaded", "AI 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도하세요.", 503);
  if (err instanceof Anthropic.APIConnectionError)
    return new AIError("network", "AI 서비스에 연결하지 못했습니다(네트워크/시간 초과).", 504);
  if (err instanceof Anthropic.APIError)
    return new AIError("api", `AI API 오류 (${err.status ?? "?"}): ${err.message}`, 502);
  return new AIError("api", `AI 처리 중 알 수 없는 오류: ${(err as Error)?.message ?? String(err)}`, 500);
}

export type RunOptions<T extends z.ZodType> = {
  system: string;
  content: BetaContentBlockParam[];
  /** 결과 제출 도구 이름과 스키마. 모델은 이 도구를 호출해 결과를 낸다. */
  resultTool: { name: string; description: string; schema: T };
  /** Google 검색 그라운딩에 해당하는 웹 검색(서버 도구) 사용 여부 */
  webSearch?: { maxUses: number };
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
};

export type RunResult<T> = {
  data: T;
  /** 모델이 실제로 검색/열람한 URL 목록 (출처 검증용) */
  visitedSources: SourceRef[];
};

const MAX_ROUNDS = 8;

export async function runStructured<T extends z.ZodType>(opts: RunOptions<T>): Promise<RunResult<z.infer<T>>> {
  const anthropic = getClient();
  const { resultTool } = opts;
  const inputSchema = z.toJSONSchema(resultTool.schema, { target: "draft-7" }) as Record<string, unknown>;
  delete inputSchema.$schema;

  const tools: BetaToolUnion[] = [];
  if (opts.webSearch) {
    tools.push({ type: "web_search_20260209", name: "web_search", max_uses: opts.webSearch.maxUses });
    tools.push({ type: "web_fetch_20260209", name: "web_fetch", max_uses: opts.webSearch.maxUses });
  }
  tools.push({
    name: resultTool.name,
    description: resultTool.description,
    input_schema: inputSchema as { type: "object"; [k: string]: unknown },
    eager_input_streaming: true,
  });

  const messages: BetaMessageParam[] = [{ role: "user", content: opts.content }];
  const visited = new Map<string, SourceRef>();

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let msg;
    try {
      const stream = anthropic.beta.messages.stream({
        model: MODEL,
        max_tokens: 64000,
        thinking: { type: "adaptive" },
        output_config: { effort: opts.effort ?? "high" },
        system: opts.system,
        tools,
        tool_choice: { type: "auto" },
        messages,
        ...(FALLBACK_MODELS.has(MODEL)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      });
      msg = await stream.finalMessage();
    } catch (err) {
      if (err instanceof Anthropic.AnthropicError && !(err instanceof Anthropic.APIError)) {
        // 스트림 중 도구 입력 JSON이 깨진 경우 등 — 같은 턴을 다시 요청
        if (round < MAX_ROUNDS - 1) continue;
      }
      throw toAIError(err);
    }

    collectSources(msg.content, visited);

    if (msg.stop_reason === "refusal") {
      throw new AIError("refusal", "AI가 이 요청을 처리하지 않았습니다. 입력 내용을 확인 후 다시 시도하세요.", 422);
    }
    if (msg.stop_reason === "max_tokens") {
      throw new AIError("bad_output", "입력이 너무 길어 AI 응답이 잘렸습니다. 입력을 나눠서 시도하세요.", 422);
    }

    messages.push({ role: "assistant", content: msg.content as BetaContentBlockParam[] });

    if (msg.stop_reason === "pause_turn") continue;

    const calls = msg.content.filter(
      (b): b is Extract<BetaContentBlock, { type: "tool_use" }> => b.type === "tool_use",
    );
    const call = calls.find((c) => c.name === resultTool.name);
    if (call) {
      const parsed = resultTool.schema.safeParse(call.input);
      if (parsed.success) {
        return { data: parsed.data, visitedSources: [...visited.values()] };
      }
      const issues = parsed.error.issues
        .slice(0, 15)
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("\n");
      messages.push({
        role: "user",
        content: calls.map((c) => ({
          type: "tool_result" as const,
          tool_use_id: c.id,
          is_error: true,
          content:
            c.id === call.id
              ? `스키마 검증 실패. 아래 항목을 고쳐 ${resultTool.name}을(를) 다시 호출하세요.\n${issues}`
              : `알 수 없는 도구입니다. ${resultTool.name}만 사용하세요.`,
        })),
      });
      continue;
    }
    if (calls.length > 0) {
      messages.push({
        role: "user",
        content: calls.map((c) => ({
          type: "tool_result" as const,
          tool_use_id: c.id,
          is_error: true,
          content: `알 수 없는 도구입니다. ${resultTool.name}만 사용하세요.`,
        })),
      });
      continue;
    }
    messages.push({
      role: "user",
      content: `결과를 텍스트로 쓰지 말고 반드시 ${resultTool.name} 도구를 호출해 제출하세요.`,
    });
  }
  throw new AIError("bad_output", "AI가 올바른 형식의 결과를 내지 못했습니다. 다시 시도하세요.", 502);
}

function collectSources(blocks: BetaContentBlock[], into: Map<string, SourceRef>) {
  for (const b of blocks) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content) into.set(normUrl(r.url), { title: r.title, url: r.url });
    } else if (b.type === "web_fetch_tool_result") {
      const c = b.content as { type?: string; url?: string; content?: { title?: string | null } };
      if (c?.type === "web_fetch_result" && c.url) {
        into.set(normUrl(c.url), { title: c.content?.title ?? c.url, url: c.url });
      }
    }
  }
}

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
 * 모델이 출력에 적은 출처 URL 중 실제로 검색/열람한 URL만 남긴다.
 * (존재하지 않는 출처를 지어내는 것을 차단)
 */
export function keepVerifiedSources(cited: SourceRef[], visited: SourceRef[]): SourceRef[] {
  const map = new Map(visited.map((s) => [normUrl(s.url), s]));
  const out = new Map<string, SourceRef>();
  for (const c of cited) {
    const hit = map.get(normUrl(c.url));
    if (hit) out.set(normUrl(hit.url), { title: c.title || hit.title, url: hit.url });
  }
  return [...out.values()];
}
