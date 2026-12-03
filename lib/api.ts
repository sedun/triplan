import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AIError } from "./ai/runner";
import { ConfigError } from "./db";
import { getTripRow, isOwner } from "./repo";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof AIError)
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.httpStatus });
  if (err instanceof ConfigError) return NextResponse.json({ error: err.message, code: "config" }, { status: 503 });
  if (err instanceof ZodError)
    return NextResponse.json(
      { error: "요청 형식이 올바르지 않습니다.", issues: err.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.message}`) },
      { status: 400 },
    );
  console.error(err);
  return NextResponse.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
}

export async function requireTrip(token: string) {
  const row = await getTripRow(token);
  if (!row) throw new HttpError(404, "여행을 찾을 수 없습니다. 링크를 확인하세요.");
  return row;
}

export async function requireOwner(req: Request, token: string) {
  const row = await requireTrip(token);
  if (!isOwner(row, req.headers.get("x-owner-key"))) {
    throw new HttpError(403, "이 작업은 여행을 만든 사람(편집 권한)만 할 수 있습니다.");
  }
  return row;
}
