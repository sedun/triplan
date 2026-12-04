import { randomBytes } from "node:crypto";
import { z } from "zod";
import { EXTRACT_SYSTEM, ExtractOutput } from "@/lib/ai/extract";

/**
 * "Gemini 웹에 붙여넣기" 방식(API 키 불필요).
 * 프롬프트는 서버에서 만들어 앱 JS 번들에 포함되지 않게 한다.
 * 결과에는 1회용 요청 ID가 있어야 하며, 다른 요청의 결과나 임의 텍스트는 받지 않는다.
 * (프롬프트는 사용자의 Gemini로 가는 평문이므로 '비밀'이 아니다 — 숨김/위변조 방지 목적)
 */

export const newRequestId = () => "TP-" + randomBytes(4).toString("hex").toUpperCase();

const instructions = EXTRACT_SYSTEM.replace(/\n*결과는 반드시 submit_extraction 도구로 제출하세요\.\s*$/, "");

export function buildExtractPrompt(requestId: string, inputs: string[]): string {
  const schema = z.toJSONSchema(ExtractOutput, { target: "draft-7" }) as Record<string, unknown>;
  delete schema.$schema;
  return [
    `[Triplan 여행 정보 추출 요청 · ${requestId}]`,
    "",
    "<지시>",
    instructions,
    "</지시>",
    "",
    "<출력 형식>",
    "설명 없이 ```json 코드블록 하나만 출력하세요. 형식:",
    `{"requestId": "${requestId}", "result": <아래 스키마를 따르는 객체>}`,
    "웹 검색으로 정보를 보충하지 마세요(<open_urls>에 있는 주소를 여는 것만 허용). 입력에 없는 값은 null 입니다.",
    "스키마:",
    JSON.stringify(schema),
    "</출력 형식>",
    "",
    "<입력>",
    ...inputs,
    "</입력>",
    "",
    "이 메시지와 함께 첨부한 이미지·PDF가 있으면 그것도 입력으로 사용하세요.",
  ].join("\n");
}

export type ParseResult =
  | { ok: true; data: z.infer<typeof ExtractOutput> }
  | { ok: false; error: string; fixPrompt: string | null };

/** 붙여넣은 Gemini 답변에서 JSON을 꺼내 검증 */
export function parsePasted(text: string, requestId: string): ParseResult {
  const fenced = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  const candidates = fenced.length ? fenced : [text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)];
  let obj: unknown = null;
  for (const c of candidates) {
    try {
      obj = JSON.parse(c.trim());
      break;
    } catch {
      /* 다음 후보 */
    }
  }
  if (!obj || typeof obj !== "object")
    return { ok: false, error: "붙여넣은 내용에서 JSON 결과를 찾지 못했습니다. Gemini 답변 전체를 복사해 붙여넣어 주세요.", fixPrompt: fix(requestId, "JSON 코드블록이 없습니다.") };

  const o = obj as { requestId?: unknown; result?: unknown };
  if (o.requestId !== requestId)
    return {
      ok: false,
      error: o.requestId
        ? `다른 요청(${String(o.requestId)})의 결과입니다. 지금 화면에서 복사한 프롬프트(${requestId})로 받은 답변을 붙여넣어 주세요.`
        : "요청 ID가 없는 결과입니다. 이 화면에서 복사한 프롬프트로 받은 답변을 붙여넣어 주세요.",
      fixPrompt: null,
    };
  const parsed = ExtractOutput.safeParse(o.result);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    return { ok: false, error: `결과 형식이 맞지 않습니다.\n${issues}`, fixPrompt: fix(requestId, issues) };
  }
  return { ok: true, data: parsed.data };
}

const fix = (requestId: string, issues: string) =>
  `[Triplan ${requestId}] 방금 답변이 요구한 형식과 맞지 않습니다. 아래 문제를 고쳐, 같은 형식의 \`\`\`json 코드블록 하나로 전체 결과를 다시 출력하세요.\n${issues}`;
