import { readFileSync } from "node:fs";
import postgres from "postgres";

// .env.local / .env 의 DATABASE_URL 도 읽는다 (Node 20.12+)
for (const f of [".env.local", ".env"]) {
  try { process.loadEnvFile(f); } catch {}
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL 환경변수가 필요합니다.");
  process.exit(1);
}
const sql = postgres(url, { max: 1, prepare: false });
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
try {
  await sql.unsafe(schema);
  console.log("스키마 적용 완료");
} finally {
  await sql.end();
}
