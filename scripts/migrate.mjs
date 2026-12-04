import { readFileSync } from "node:fs";
import postgres from "postgres";

// .env.local / .env 의 DATABASE_URL 도 읽는다 (Node 20.12+)
for (const f of [".env.local", ".env"]) {
  try { process.loadEnvFile(f); } catch {}
}

// --build: `npm run build` 중 실행. Vercel에서는 DB가 반드시 필요하고,
// 로컬 빌드에서 DATABASE_URL이 없으면 건너뛴다. 스키마는 여러 번 실행해도 안전하다.
const duringBuild = process.argv.includes("--build");
const url = process.env.DATABASE_URL;
if (!url) {
  if (duringBuild && !process.env.VERCEL) {
    console.log("DATABASE_URL 없음: 스키마 적용을 건너뜁니다.");
    process.exit(0);
  }
  console.error("DATABASE_URL 환경변수가 필요합니다." + (process.env.VERCEL ? " Vercel 프로젝트에 Postgres(Neon)를 연결하세요." : ""));
  process.exit(1);
}
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
try {
  await sql.unsafe(schema);
  console.log("스키마 적용 완료");
} finally {
  await sql.end();
}
