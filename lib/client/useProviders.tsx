"use client";

import { useEffect, useState } from "react";

export type ProviderInfo = { id: "anthropic" | "gemini"; label: string; model: string };

/** 서버에 키가 설정된 AI 목록 (null = 불러오는 중, 오프라인이면 빈 배열) */
export function useProviders() {
  const [list, setList] = useState<ProviderInfo[] | null>(null);
  useEffect(() => {
    fetch("/api/config", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setList(d.providers ?? []))
      .catch(() => setList([]));
  }, []);
  return list;
}

export function ProviderSelect({
  list,
  value,
  onChange,
  compact,
}: {
  list: ProviderInfo[];
  value: string | null;
  onChange: (v: ProviderInfo["id"]) => void;
  compact?: boolean;
}) {
  if (list.length === 0) return null;
  return (
    <label className={compact ? "row small" : "field"} style={compact ? { gap: 6 } : undefined}>
      <span className={compact ? "muted" : undefined} style={compact ? undefined : { fontSize: 13, color: "var(--muted)", fontWeight: 600 }}>AI 엔진</span>
      <select className="select" style={compact ? { minHeight: 34, width: "auto", padding: "4px 8px" } : undefined}
        value={value ?? list[0].id} onChange={(e) => onChange(e.target.value as ProviderInfo["id"])} disabled={list.length < 2}>
        {list.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.model})</option>)}
      </select>
    </label>
  );
}
