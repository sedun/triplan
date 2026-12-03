import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;
const g = globalThis as unknown as { __triplanSql?: Sql };

export class ConfigError extends Error {}

export function db(): Sql {
  if (g.__triplanSql) return g.__triplanSql;
  const url = process.env.DATABASE_URL;
  if (!url) throw new ConfigError("서버에 DATABASE_URL이 설정되지 않았습니다.");
  // prepare:false — Neon/Supabase 등 풀러(pgbouncer) 환경 호환
  g.__triplanSql = postgres(url, { max: 5, prepare: false, idle_timeout: 20 });
  return g.__triplanSql;
}
