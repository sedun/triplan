"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { forgetTrip, listTrips, type SavedTrip } from "@/lib/client/store";
import { THEMES, type ThemeKey } from "@/lib/themes";

export function MyTrips() {
  const [trips, setTrips] = useState<SavedTrip[] | null>(null);
  useEffect(() => setTrips(listTrips()), []);
  if (!trips) return null;
  if (trips.length === 0)
    return <p className="muted small">이 기기에서 연 여행이 여기에 표시됩니다. 공유받은 링크도 한 번 열면 오프라인에서 다시 볼 수 있어요.</p>;
  return (
    <section>
      <h2 className="h2">이 기기의 여행</h2>
      <div className="stack">
        {trips.map((t) => (
          <div key={t.token} className="card row" data-theme={t.theme}>
            <span style={{ fontSize: 24 }}>{THEMES[t.theme as ThemeKey]?.motif ?? "✈️"}</span>
            <div style={{ minWidth: 0 }}>
              <Link href={`/t/${t.token}`} style={{ fontWeight: 700, color: "var(--text)", textDecoration: "none" }}>{t.title}</Link>
              <div className="small muted">
                {t.startDate ?? "날짜 미정"} · {t.owner ? "내가 만든 여행" : "공유받은 여행"}
              </div>
            </div>
            <span className="spacer" />
            <button
              className="btn ghost small"
              onClick={() => {
                if (confirm("이 기기에서 목록과 오프라인 저장본을 지울까요? (여행 자체는 삭제되지 않습니다)")) {
                  forgetTrip(t.token);
                  setTrips(listTrips());
                }
              }}
            >
              목록에서 제거
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
