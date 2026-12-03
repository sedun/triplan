"use client";

import type { TripState } from "@/lib/types";

/** 브라우저 로컬 저장소: 편집 키, 내 여행 목록, 오프라인 스냅샷, 미전송 변경 대기열 */

const K = {
  owner: (t: string) => `triplan:owner:${t}`,
  snap: (t: string) => `triplan:snap:${t}`,
  queue: (t: string) => `triplan:queue:${t}`,
  me: (t: string) => `triplan:me:${t}`,
  trips: "triplan:trips",
};

const read = <T,>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 저장 공간 부족 등 — 오프라인 캐시만 실패, 앱은 계속 동작 */
  }
};

export const getOwnerKey = (t: string) => read<string | null>(K.owner(t), null);
export const setOwnerKey = (t: string, key: string) => write(K.owner(t), key);

export const getMe = (t: string) => read<string | null>(K.me(t), null);
export const setMe = (t: string, travelerId: string | null) => write(K.me(t), travelerId);

export type SavedTrip = { token: string; title: string; theme: string; startDate: string | null; owner: boolean; savedAt: string };
export const listTrips = () => read<SavedTrip[]>(K.trips, []);
export function rememberTrip(t: SavedTrip) {
  const rest = listTrips().filter((x) => x.token !== t.token);
  write(K.trips, [t, ...rest].slice(0, 50));
}
export function forgetTrip(token: string) {
  write(K.trips, listTrips().filter((x) => x.token !== token));
  localStorage.removeItem(K.snap(token));
  localStorage.removeItem(K.queue(token));
}

export type Snapshot = TripState & { isOwner: boolean; savedAt: string };
export const getSnapshot = (t: string) => read<Snapshot | null>(K.snap(t), null);
export const saveSnapshot = (t: string, s: Snapshot) => write(K.snap(t), s);

/** 오프라인 중 쌓인 변경. 각 작업은 멱등(같은 값을 여러 번 보내도 결과 동일)하게 설계 */
export type PendingOp =
  | { kind: "check"; itemId: string; checked: boolean }
  | { kind: "addItem"; id: string; travelerId: string | null; category: string; label: string }
  | { kind: "deleteItem"; itemId: string }
  | { kind: "memo"; id: string; dayNumber: number; afterItemId: string | null; content: string }
  | { kind: "deleteMemo"; id: string };

export const getQueue = (t: string) => read<PendingOp[]>(K.queue(t), []);
export const setQueue = (t: string, q: PendingOp[]) => write(K.queue(t), q);

export function enqueue(t: string, op: PendingOp) {
  let q = getQueue(t);
  // 같은 대상에 대한 이전 작업은 최신 것으로 대체
  if (op.kind === "check") q = q.filter((o) => !(o.kind === "check" && o.itemId === op.itemId));
  if (op.kind === "memo") q = q.filter((o) => !(o.kind === "memo" && o.id === op.id));
  q.push(op);
  setQueue(t, q);
}

export function opRequest(token: string, op: PendingOp, ownerKey: string | null): [string, RequestInit] {
  const base = `/api/trips/${token}`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (ownerKey) headers["x-owner-key"] = ownerKey;
  switch (op.kind) {
    case "check":
      return [`${base}/checklist/items/${op.itemId}`, { method: "PATCH", headers, body: JSON.stringify({ checked: op.checked }) }];
    case "addItem":
      return [`${base}/checklist/items`, { method: "POST", headers, body: JSON.stringify(op) }];
    case "deleteItem":
      return [`${base}/checklist/items/${op.itemId}`, { method: "DELETE", headers }];
    case "memo":
      return [`${base}/memos`, { method: "PUT", headers, body: JSON.stringify(op) }];
    case "deleteMemo":
      return [`${base}/memos/${op.id}`, { method: "DELETE", headers }];
  }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** JSON API 호출. 실패 시 서버가 준 에러 메시지를 그대로 던진다. */
export async function api<T = unknown>(url: string, init: RequestInit = {}, ownerKey?: string | null): Promise<T> {
  const headers = new Headers(init.headers);
  if (ownerKey) headers.set("x-owner-key", ownerKey);
  if (init.body && typeof init.body === "string") headers.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new ApiError(0, "네트워크에 연결할 수 없습니다.");
  }
  if (res.headers.get("x-triplan-offline") === "1") throw new ApiError(0, "오프라인 상태입니다.");
  if (res.status === 204) return null as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error ?? `요청 실패 (HTTP ${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}
