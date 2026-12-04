"use client";

import { useState } from "react";
import { api, ApiError, getOwnerKey, type PendingOp, type Snapshot } from "@/lib/client/store";
import type { Memo, TripPlan } from "@/lib/types";
import { PlanEditor, planProblems } from "./PlanEditor";
import { Sources } from "./Sources";
import { FamilyPlanner } from "./FamilyPlanner";
import { ProposalView } from "./ProposalView";
import { ItemCard, TravelLeg, type LinkCtx } from "./ItemCard";
import type { PublicPartner } from "@/lib/partners";

function dayRouteUrl(places: string[]): string | null {
  if (places.length < 2) return null;
  const [origin, ...rest] = places;
  const destination = rest.pop()!;
  const u = new URLSearchParams({ api: "1", origin, destination, travelmode: "transit" });
  if (rest.length) u.set("waypoints", rest.slice(0, 8).join("|"));
  return `https://www.google.com/maps/dir/?${u}`;
}

type Props = {
  data: Snapshot;
  owner: boolean;
  token: string;
  mutate: (op: PendingOp) => void;
  onEnrich: (() => void) | null;
  aiAvailable: boolean;
  onSaved: () => void;
  online: boolean;
  provider: string | null;
  partners: PublicPartner[];
};

export function ItineraryTab({ data, owner, token, mutate, onEnrich, aiAvailable, onSaved, online, provider, partners }: Props) {
  const plan = data.plan;
  const dest = plan.destinations[0];
  const linkCtx: LinkCtx = { token, city: dest?.city ?? null, country: dest?.countryCode ?? null, date: null, partners };
  const [editing, setEditing] = useState<TripPlan | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!editing) return;
    const problems = planProblems(editing);
    if (problems.length) return setErr(problems.join("\n"));
    setSaving(true);
    setErr(null);
    try {
      await api(`/api/trips/${token}`, { method: "PUT", body: JSON.stringify({ plan: editing }) }, getOwnerKey(token));
      setEditing(null);
      onSaved();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="stack" style={{ marginTop: 12 }}>
        <PlanEditor value={editing} onChange={setEditing} />
        {err && <div className="alert error" style={{ whiteSpace: "pre-wrap" }}>{err}</div>}
        <div className="row">
          <button className="btn secondary" onClick={() => setEditing(null)} disabled={saving}>취소</button>
          <span className="spacer" />
          <button className="btn" onClick={save} disabled={saving}>{saving ? "저장 중…" : "저장"}</button>
        </div>
        <p className="small muted">항공편이나 일정을 바꿨다면 저장 후 ‘경로·항공 정보 다시 만들기’를 눌러 추천 경로와 대조 결과를 갱신하세요.</p>
      </div>
    );
  }

  const memosFor = (day: number, after: string | null) => data.memos.filter((m) => m.dayNumber === day && m.afterItemId === after);
  const dayNums = new Set(plan.days.map((d) => d.dayNumber));
  const orphanMemos = data.memos.filter((m) => m.dayNumber !== 0 && (!dayNums.has(m.dayNumber) ||
    (m.afterItemId && !plan.days.find((d) => d.dayNumber === m.dayNumber)?.items.some((i) => i.id === m.afterItemId))));

  return (
    <div style={{ marginTop: 8 }}>
      {owner && (
        <div className="row" style={{ marginBottom: 4 }}>
          <button className="btn secondary small" onClick={() => setEditing(structuredClone(plan))}>일정·항공 수정</button>
          {onEnrich && (
            <button className="btn secondary small" onClick={onEnrich} disabled={data.enrich.status === "running"}>
              {aiAvailable ? (plan.route ? "경로·항공 정보 다시 만들기" : "추천 경로·항공 정보 만들기") : "항공편 운항 정보 대조"}
            </button>
          )}
        </div>
      )}

      {owner && <FamilyPlanner data={data} token={token} online={online} aiAvailable={aiAvailable} provider={provider} onChanged={onSaved} />}
      {owner && plan.proposal && <ProposalView data={data} token={token} proposal={plan.proposal} ctx={linkCtx} onChanged={onSaved} />}

      {plan.missingInfo.length > 0 && (
        <div className="alert warn" style={{ marginTop: 10 }}>
          <b>확인이 필요한 정보</b>
          <ul>{plan.missingInfo.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}

      {(owner || memosFor(0, null).length > 0) && (
        <section className="day">
          <div className="day-head"><span className="num">여행 전체 메모</span></div>
          <MemoList memos={memosFor(0, null)} owner={owner} mutate={mutate} />
          {owner && <AddMemo day={0} after={null} mutate={mutate} label="+ 전체 메모 (예: 비상연락처, 여행자보험)" />}
        </section>
      )}

      {plan.days.length === 0 && <p className="muted" style={{ marginTop: 16 }}>날짜별 일정이 없습니다.{owner && " ‘일정·항공 수정’에서 추가할 수 있어요."}</p>}

      {plan.days.map((day) => {
        const route = plan.route?.days.find((r) => r.dayNumber === day.dayNumber);
        const flights = plan.flights.filter((f) => day.date && f.departure.localDateTime?.startsWith(day.date));
        return (
          <section key={day.dayNumber} className="day">
            <div className="day-head">
              <span className="num">Day {day.dayNumber}</span>
              <span className="muted">{day.date ?? ""}{day.title ? ` · ${day.title}` : ""}</span>
              {(() => {
                const url = dayRouteUrl(day.items.map((i) => i.location).filter((x): x is string => Boolean(x)));
                return url ? <a className="small" style={{ marginLeft: "auto" }} href={url} target="_blank" rel="noopener noreferrer">🗺 구글 지도 경로 ↗</a> : null;
              })()}
            </div>
            <MemoList memos={memosFor(day.dayNumber, null)} owner={owner} mutate={mutate} />
            {owner && <AddMemo day={day.dayNumber} after={null} mutate={mutate} label="+ 이 날 메모" />}

            <div className="timeline">
              {flights.map((f) => (
                <div key={f.id} className="tl-item card" style={{ marginTop: 8 }}>
                  <span className="time">{f.departure.localDateTime?.slice(11, 16)}</span>
                  <b>✈️ {f.flightNumber ?? "항공편"}</b> {f.departure.airportIata ?? "?"} → {f.arrival.airportIata ?? "?"}
                  {f.departure.terminal && <span className="muted small"> · 출발 T{f.departure.terminal.replace(/^T/i, "")}</span>}
                </div>
              ))}
              {day.items.map((it) => (
                <div key={it.id}>
                  <ItemCard it={it} ctx={{ ...linkCtx, date: day.date }} />
                  <MemoList memos={memosFor(day.dayNumber, it.id)} owner={owner} mutate={mutate} />
                  {owner && <AddMemo day={day.dayNumber} after={it.id} mutate={mutate} label="+ 메모" />}
                  {it.travelToNext && <TravelLeg t={it.travelToNext} />}
                </div>
              ))}
            </div>

            {route && (route.steps.length > 0 || route.tips.length > 0) && (
              <div className="route">
                <div className="row"><span className="badge">AI 추천 경로</span><span className="small">{route.summary}</span></div>
                {route.steps.length > 0 && (
                  <ol>
                    {route.steps.map((s, i) => (
                      <li key={i}>
                        {s.from} → {s.to} · <b>{s.mode}</b>{s.duration ? ` · ${s.duration}` : ""}
                        {s.note && <div className="small muted">{s.note}</div>}
                      </li>
                    ))}
                  </ol>
                )}
                {route.tips.length > 0 && <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{route.tips.map((x, i) => <li key={i} className="small">{x}</li>)}</ul>}
              </div>
            )}
          </section>
        );
      })}

      {orphanMemos.length > 0 && (
        <section className="day">
          <div className="day-head"><span className="num">기타 메모</span><span className="small muted">일정이 바뀌어 위치를 잃은 메모</span></div>
          <MemoList memos={orphanMemos} owner={owner} mutate={mutate} />
        </section>
      )}

      {plan.route && (
        <p className="small muted" style={{ marginTop: 20 }}>
          추천 경로는 AI가 사용자 일정을 바탕으로 제안한 것이며, 이동 시간은 근사치입니다. <Sources sources={plan.route.sources} />
        </p>
      )}
    </div>
  );
}

function MemoList({ memos, owner, mutate }: { memos: Memo[]; owner: boolean; mutate: (op: PendingOp) => void }) {
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  return (
    <>
      {memos.map((m) =>
        editId === m.id ? (
          <div key={m.id} className="memo stack">
            <textarea className="textarea" style={{ minHeight: 80 }} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
            <div className="row">
              <button className="btn small" disabled={!draft.trim()}
                onClick={() => { mutate({ kind: "memo", id: m.id, dayNumber: m.dayNumber, afterItemId: m.afterItemId, content: draft.trim() }); setEditId(null); }}>저장</button>
              <button className="btn ghost small" onClick={() => setEditId(null)}>취소</button>
              <span className="spacer" />
              <button className="btn danger small" onClick={() => { if (confirm("메모를 삭제할까요?")) mutate({ kind: "deleteMemo", id: m.id }); }}>삭제</button>
            </div>
          </div>
        ) : (
          <div key={m.id} className="memo" onClick={() => { if (owner) { setEditId(m.id); setDraft(m.content); } }} style={{ cursor: owner ? "pointer" : "default" }}>
            📝 {m.content}
          </div>
        ),
      )}
    </>
  );
}

function AddMemo({ day, after, mutate, label }: { day: number; after: string | null; mutate: (op: PendingOp) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (!open) return <button className="btn ghost small memo-add" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="memo stack">
      <textarea className="textarea" style={{ minHeight: 80 }} autoFocus value={text} onChange={(e) => setText(e.target.value)}
        placeholder="바우처 번호, 짐 보관 위치, 집합 시간 등" />
      <div className="row">
        <button className="btn small" disabled={!text.trim()}
          onClick={() => { mutate({ kind: "memo", id: crypto.randomUUID(), dayNumber: day, afterItemId: after, content: text.trim() }); setText(""); setOpen(false); }}>추가</button>
        <button className="btn ghost small" onClick={() => setOpen(false)}>취소</button>
      </div>
    </div>
  );
}
