import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { themeFor } from "./themes";
import type { AIProvider } from "./ai/common";
import type { ChecklistItem, ChecklistMeta, JobStatus, Memo, Traveler, TripPlan, TripState } from "./types";

const STALE_JOB_MS = 6 * 60 * 1000;

export const newToken = (bytes = 16) => randomBytes(bytes).toString("base64url");
const hashKey = (k: string) => createHash("sha256").update(k).digest("hex");

type TripRow = {
  id: string;
  share_token: string;
  owner_key_hash: string;
  title: string;
  theme: string;
  plan: TripPlan;
  checklist_meta: ChecklistMeta | null;
  ai_provider: AIProvider | null;
  enrich_status: JobStatus;
  enrich_error: string | null;
  enrich_started_at: Date | null;
  checklist_status: JobStatus;
  checklist_error: string | null;
  checklist_started_at: Date | null;
  rev: string;
  updated_at: Date;
};

export async function createTrip(plan: TripPlan, aiProvider: AIProvider | null): Promise<{ shareToken: string; ownerKey: string }> {
  const shareToken = newToken(16);
  const ownerKey = newToken(24);
  const theme = themeFor(plan.destinations.map((d) => d.countryCode));
  await db()`
    insert into trips (share_token, owner_key_hash, title, theme, plan, ai_provider)
    values (${shareToken}, ${hashKey(ownerKey)}, ${plan.title}, ${theme}, ${db().json(plan as never)}, ${aiProvider})`;
  return { shareToken, ownerKey };
}

export async function getTripRow(shareToken: string): Promise<TripRow | null> {
  const rows = await db()<TripRow[]>`select * from trips where share_token = ${shareToken}`;
  return rows[0] ?? null;
}

export function isOwner(row: TripRow, ownerKey: string | null): boolean {
  if (!ownerKey) return false;
  const a = Buffer.from(hashKey(ownerKey));
  const b = Buffer.from(row.owner_key_hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

const jobStatus = (s: JobStatus, started: Date | null): JobStatus =>
  s === "running" && started && Date.now() - started.getTime() > STALE_JOB_MS ? "error" : s;

export async function loadState(row: TripRow): Promise<TripState> {
  const sql = db();
  const [travelers, items, memos] = await Promise.all([
    sql<{ id: string; name: string; age_group: Traveler["ageGroup"]; note: string | null }[]>`
      select id, name, age_group, note from travelers where trip_id = ${row.id} order by position, created_at`,
    sql<{
      id: string; traveler_id: string | null; category: string; label: string; reason: string | null;
      priority: ChecklistItem["priority"]; source: ChecklistItem["source"]; checked: boolean; checked_at: Date | null;
    }[]>`
      select id, traveler_id, category, label, reason, priority, source, checked, checked_at
      from checklist_items where trip_id = ${row.id} order by position, created_at`,
    sql<{ id: string; day_number: number; after_item_id: string | null; content: string; updated_at: Date }[]>`
      select id, day_number, after_item_id, content, updated_at from memos where trip_id = ${row.id} order by created_at`,
  ]);
  const enrichStatus = jobStatus(row.enrich_status, row.enrich_started_at);
  const checklistStatus = jobStatus(row.checklist_status, row.checklist_started_at);
  return {
    shareToken: row.share_token,
    title: row.title,
    theme: row.theme,
    plan: row.plan,
    travelers: travelers.map((t) => ({ id: t.id, name: t.name, ageGroup: t.age_group, note: t.note })),
    checklist: items.map((i) => ({
      id: i.id,
      travelerId: i.traveler_id,
      category: i.category,
      label: i.label,
      reason: i.reason,
      priority: i.priority,
      source: i.source,
      checked: i.checked,
      checkedAt: i.checked_at?.toISOString() ?? null,
    })),
    checklistMeta: row.checklist_meta,
    aiProvider: row.ai_provider,
    memos: memos.map((m) => ({
      id: m.id,
      dayNumber: m.day_number,
      afterItemId: m.after_item_id,
      content: m.content,
      updatedAt: m.updated_at.toISOString(),
    })),
    enrich: {
      status: enrichStatus,
      error: enrichStatus === "error" ? (row.enrich_error ?? "작업이 시간 내에 끝나지 않았습니다. 다시 시도하세요.") : null,
    },
    checklistJob: {
      status: checklistStatus,
      error: checklistStatus === "error" ? (row.checklist_error ?? "작업이 시간 내에 끝나지 않았습니다. 다시 시도하세요.") : null,
    },
    rev: Number(row.rev),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function bump(tripId: string) {
  await db()`update trips set rev = rev + 1, updated_at = now() where id = ${tripId}`;
}

export async function updatePlan(tripId: string, plan: TripPlan) {
  const theme = themeFor(plan.destinations.map((d) => d.countryCode));
  await db()`
    update trips set plan = ${db().json(plan as never)}, title = ${plan.title}, theme = ${theme},
      rev = rev + 1, updated_at = now()
    where id = ${tripId}`;
}

/* ---------- 비동기 AI 작업 상태 ---------- */

export async function setAiProvider(tripId: string, p: AIProvider) {
  await db()`update trips set ai_provider = ${p} where id = ${tripId} and ai_provider is distinct from ${p}`;
}

export async function tryStartJob(tripId: string, job: "enrich" | "checklist"): Promise<boolean> {
  const cutoff = new Date(Date.now() - STALE_JOB_MS);
  const rows =
    job === "enrich"
      ? await db()`
          update trips set enrich_status = 'running', enrich_error = null, enrich_started_at = now(), rev = rev + 1, updated_at = now()
          where id = ${tripId} and (enrich_status <> 'running' or enrich_started_at < ${cutoff}) returning id`
      : await db()`
          update trips set checklist_status = 'running', checklist_error = null, checklist_started_at = now(), rev = rev + 1, updated_at = now()
          where id = ${tripId} and (checklist_status <> 'running' or checklist_started_at < ${cutoff}) returning id`;
  return rows.length > 0;
}

export async function finishJob(tripId: string, job: "enrich" | "checklist", error: string | null) {
  const status = error ? "error" : "done";
  if (job === "enrich")
    await db()`update trips set enrich_status = ${status}, enrich_error = ${error}, rev = rev + 1, updated_at = now() where id = ${tripId}`;
  else
    await db()`update trips set checklist_status = ${status}, checklist_error = ${error}, rev = rev + 1, updated_at = now() where id = ${tripId}`;
}

/* ---------- 동승자 ---------- */

export async function replaceTravelers(tripId: string, travelers: Traveler[]) {
  await db().begin(async (sql) => {
    const keep = travelers.map((t) => t.id);
    if (keep.length) await sql`delete from travelers where trip_id = ${tripId} and id <> all(${keep}::uuid[])`;
    else await sql`delete from travelers where trip_id = ${tripId}`;
    for (const [i, t] of travelers.entries()) {
      await sql`
        insert into travelers (id, trip_id, name, age_group, note, position)
        values (${t.id}, ${tripId}, ${t.name}, ${t.ageGroup}, ${t.note}, ${i})
        on conflict (id) do update set name = excluded.name, age_group = excluded.age_group,
          note = excluded.note, position = excluded.position
        where travelers.trip_id = ${tripId}`;
    }
    await sql`update trips set rev = rev + 1, updated_at = now() where id = ${tripId}`;
  });
}

/* ---------- 체크리스트 ---------- */

export async function saveGeneratedChecklist(
  tripId: string,
  meta: ChecklistMeta,
  items: { travelerId: string | null; category: string; label: string; reason: string | null; priority: string }[],
  source: "ai" | "rule" = "ai",
) {
  await db().begin(async (sql) => {
    // 재생성 시 기존 체크 상태를 (동승자, 항목명) 기준으로 이어받는다. 사용자가 직접 추가한 항목은 유지.
    const prev = await sql<{ traveler_id: string | null; label: string; checked: boolean; checked_at: Date | null }[]>`
      select traveler_id, label, checked, checked_at from checklist_items where trip_id = ${tripId} and source in ('ai', 'rule')`;
    const key = (t: string | null, l: string) => `${t ?? "common"}::${l.trim().toLowerCase()}`;
    const prevMap = new Map(prev.map((p) => [key(p.traveler_id, p.label), p]));
    await sql`delete from checklist_items where trip_id = ${tripId} and source in ('ai', 'rule')`;
    for (const [i, it] of items.entries()) {
      const p = prevMap.get(key(it.travelerId, it.label));
      await sql`
        insert into checklist_items (id, trip_id, traveler_id, category, label, reason, priority, source, checked, checked_at, position)
        values (${randomUUID()}, ${tripId}, ${it.travelerId}, ${it.category}, ${it.label}, ${it.reason},
          ${it.priority}, ${source}, ${p?.checked ?? false}, ${p?.checked_at ?? null}, ${i})`;
    }
    await sql`update trips set checklist_meta = ${sql.json(meta as never)}, rev = rev + 1, updated_at = now() where id = ${tripId}`;
  });
}

export async function setChecked(tripId: string, itemId: string, checked: boolean): Promise<boolean> {
  const rows = await db()`
    update checklist_items set checked = ${checked}, checked_at = ${checked ? new Date() : null}, updated_at = now()
    where id = ${itemId} and trip_id = ${tripId} returning id`;
  if (rows.length) await bump(tripId);
  return rows.length > 0;
}

export async function addUserItem(
  tripId: string,
  item: { id: string; travelerId: string | null; category: string; label: string },
): Promise<void> {
  await db()`
    insert into checklist_items (id, trip_id, traveler_id, category, label, priority, source, position)
    values (${item.id}, ${tripId}, ${item.travelerId}, ${item.category}, ${item.label}, 'recommended', 'user', 10000)
    on conflict (id) do nothing`;
  await bump(tripId);
}

export async function deleteItem(tripId: string, itemId: string): Promise<void> {
  await db()`delete from checklist_items where id = ${itemId} and trip_id = ${tripId}`;
  await bump(tripId);
}

/* ---------- 메모 ---------- */

export async function upsertMemo(tripId: string, m: Pick<Memo, "id" | "dayNumber" | "afterItemId" | "content">) {
  await db()`
    insert into memos (id, trip_id, day_number, after_item_id, content)
    values (${m.id}, ${tripId}, ${m.dayNumber}, ${m.afterItemId}, ${m.content})
    on conflict (id) do update set content = excluded.content, day_number = excluded.day_number,
      after_item_id = excluded.after_item_id, updated_at = now()
    where memos.trip_id = ${tripId}`;
  await bump(tripId);
}

export async function deleteMemo(tripId: string, memoId: string) {
  await db()`delete from memos where id = ${memoId} and trip_id = ${tripId}`;
  await bump(tripId);
}
