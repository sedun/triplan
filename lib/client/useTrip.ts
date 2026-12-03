"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  ApiError,
  enqueue,
  getOwnerKey,
  getQueue,
  getSnapshot,
  opRequest,
  rememberTrip,
  saveSnapshot,
  setQueue,
  type PendingOp,
  type Snapshot,
} from "./store";

const POLL_MS = 5000;

/**
 * 여행 데이터 로딩/실시간 동기화/오프라인 처리.
 * - 먼저 로컬 스냅샷을 즉시 보여주고(오프라인 열람), 서버에서 최신본을 받아 교체
 * - 화면이 보이는 동안 5초마다 rev 비교 폴링 → 다른 동승자의 체크가 반영됨
 * - 오프라인에서의 변경은 대기열에 저장 후 온라인 복귀 시 전송
 */
export function useTrip(token: string) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const revRef = useRef<number | null>(null);
  const flushing = useRef(false);

  const ownerKey = typeof window === "undefined" ? null : getOwnerKey(token);

  const applyQueue = useCallback(
    (s: Snapshot): Snapshot => {
      // 아직 서버에 못 보낸 변경을 화면에 덧씌운다
      let out = s;
      for (const op of getQueue(token)) out = applyOp(out, op);
      return out;
    },
    [token],
  );

  const refresh = useCallback(
    async (force = false) => {
      try {
        const q = !force && revRef.current != null ? `?rev=${revRef.current}` : "";
        const res = await api<Snapshot | null>(`/api/trips/${token}${q}`, { cache: "no-store" }, getOwnerKey(token));
        setOnline(true);
        setLastSynced(new Date().toISOString());
        if (!res) return;
        const snap: Snapshot = { ...res, savedAt: new Date().toISOString() };
        revRef.current = snap.rev;
        saveSnapshot(token, snap);
        rememberTrip({
          token,
          title: snap.title,
          theme: snap.theme,
          startDate: snap.plan.startDate,
          owner: snap.isOwner,
          savedAt: snap.savedAt,
        });
        setData(applyQueue(snap));
        setLoadError(null);
      } catch (e) {
        const err = e as ApiError;
        if (err.status === 0) setOnline(false);
        else if (err.status === 404) setLoadError(err.message);
        else if (!getSnapshot(token)) setLoadError(err.message);
      }
    },
    [token, applyQueue],
  );

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      let q = getQueue(token);
      while (q.length) {
        const [url, init] = opRequest(token, q[0], getOwnerKey(token));
        let res: Response;
        try {
          res = await fetch(url, init);
        } catch {
          setOnline(false);
          break; // 아직 오프라인 — 대기열 유지
        }
        // 4xx(삭제된 항목, 권한 없음 등)는 재시도해도 소용없으므로 버린다
        if (res.status >= 500) break;
        q = getQueue(token).slice(1);
        setQueue(token, q);
      }
      setPending(getQueue(token).length);
      if (getQueue(token).length === 0) await refresh(true);
    } finally {
      flushing.current = false;
    }
  }, [token, refresh]);

  useEffect(() => {
    const snap = getSnapshot(token);
    if (snap) {
      revRef.current = null; // 첫 요청은 전체 본문을 받는다
      setData(applyQueue(snap));
    }
    setPending(getQueue(token).length);
    setOnline(navigator.onLine);
    void (getQueue(token).length ? flush() : refresh(true));

    const onOnline = () => {
      setOnline(true);
      void flush();
    };
    const onOffline = () => setOnline(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") void (getQueue(token).length ? flush() : refresh());
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void (getQueue(token).length ? flush() : refresh());
      }
    }, POLL_MS);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [token, refresh, flush, applyQueue]);

  /** 오프라인 가능한 변경: 화면에 즉시 반영 → 대기열 → 전송 */
  const mutate = useCallback(
    (op: PendingOp) => {
      enqueue(token, op);
      setPending(getQueue(token).length);
      setData((d) => (d ? applyOp(d, op) : d));
      void flush();
    },
    [token, flush],
  );

  return { data, loadError, online, pending, lastSynced, ownerKey, refresh: () => refresh(true), mutate };
}

function applyOp(s: Snapshot, op: PendingOp): Snapshot {
  switch (op.kind) {
    case "check":
      return {
        ...s,
        checklist: s.checklist.map((i) =>
          i.id === op.itemId ? { ...i, checked: op.checked, checkedAt: op.checked ? new Date().toISOString() : null } : i,
        ),
      };
    case "addItem":
      if (s.checklist.some((i) => i.id === op.id)) return s;
      return {
        ...s,
        checklist: [
          ...s.checklist,
          { id: op.id, travelerId: op.travelerId, category: op.category, label: op.label, reason: null, priority: "recommended", source: "user", checked: false, checkedAt: null },
        ],
      };
    case "deleteItem":
      return { ...s, checklist: s.checklist.filter((i) => i.id !== op.itemId) };
    case "memo": {
      const exists = s.memos.some((m) => m.id === op.id);
      const memo = { id: op.id, dayNumber: op.dayNumber, afterItemId: op.afterItemId, content: op.content, updatedAt: new Date().toISOString() };
      return { ...s, memos: exists ? s.memos.map((m) => (m.id === op.id ? memo : m)) : [...s.memos, memo] };
    }
    case "deleteMemo":
      return { ...s, memos: s.memos.filter((m) => m.id !== op.id) };
  }
}
