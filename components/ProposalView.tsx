"use client";

import { useState } from "react";
import { api, ApiError, getOwnerKey, type Snapshot } from "@/lib/client/store";
import type { PlanProposal } from "@/lib/types";
import { ItemCard, TravelLeg, type LinkCtx } from "./ItemCard";
import { Sources } from "./Sources";

/** AI 일정안 검토: 확인 후 '적용'할 때만 실제 일정이 바뀐다 */
export function ProposalView({ data, token, proposal, ctx, onChanged }: {
  data: Snapshot; token: string; proposal: PlanProposal; ctx: LinkCtx; onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const warnCount = proposal.days.reduce((n, d) => n + d.items.filter((i) => i.warnings?.length).length, 0);

  const put = async (plan: Snapshot["plan"]) => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/trips/${token}`, { method: "PUT", body: JSON.stringify({ plan }) }, getOwnerKey(token));
      onChanged();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  const apply = () => {
    if (!confirm("이 일정안으로 일정을 바꿀까요? 확정 일정과 그 메모는 유지돼요.")) return;
    // 경로 추천은 바뀐 일정과 맞지 않으므로 지운다
    void put({ ...data.plan, days: proposal.days, proposal: null, route: null });
  };
  const discard = () => {
    if (confirm("일정안을 버릴까요?")) void put({ ...data.plan, proposal: null });
  };

  return (
    <section className="proposal stack" style={{ marginTop: 12 }}>
      <div className="row">
        <b>📝 AI 일정안</b>
        <span className={`badge ${proposal.validation === "google" ? "ok" : "gray"}`}>
          {proposal.validation === "google" ? "지도로 장소·이동시간 확인" : "이동시간 AI 추정"}
        </span>
        {warnCount > 0 && <span className="badge warn">확인 필요 {warnCount}</span>}
      </div>
      {proposal.notes.length > 0 && <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{proposal.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}

      {proposal.days.map((d) => (
        <details key={d.dayNumber} open={d.dayNumber === 1}>
          <summary><b>Day {d.dayNumber}</b> <span className="muted small">{d.date}{d.title ? ` · ${d.title}` : ""} · {d.items.length}개</span></summary>
          <div className="timeline">
            {d.items.map((it) => (
              <div key={it.id}>
                <ItemCard it={it} ctx={{ ...ctx, date: d.date }} />
                {it.travelToNext && <TravelLeg t={it.travelToNext} />}
              </div>
            ))}
          </div>
        </details>
      ))}
      {proposal.sources.length > 0 && <div className="small muted">참고한 출처: <Sources sources={proposal.sources} /></div>}
      {err && <div className="alert error">{err}</div>}
      <div className="row">
        <button className="btn secondary" onClick={discard} disabled={busy}>버리기</button>
        <span className="spacer" />
        <button className="btn" onClick={apply} disabled={busy}>이 일정안 적용</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>AI 제안은 참고용이에요. 영업시간·예약 가능 여부는 방문 전 다시 확인하세요.</p>
    </section>
  );
}
