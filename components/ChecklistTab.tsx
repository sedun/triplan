"use client";

import { useEffect, useMemo, useState } from "react";
import { api, ApiError, getMe, getOwnerKey, setMe, type PendingOp, type Snapshot } from "@/lib/client/store";
import { AGE_GROUP_LABEL, AGE_GROUPS, type AgeGroup, type ChecklistItem, type Traveler } from "@/lib/types";
import { Sources } from "./Sources";

type Props = {
  data: Snapshot;
  owner: boolean;
  token: string;
  mutate: (op: PendingOp) => void;
  refresh: () => void;
  online: boolean;
  provider: string | null;
  aiAvailable: boolean;
};

const COMMON = "common";

export function ChecklistTab({ data, owner, token, mutate, refresh, online, provider, aiAvailable }: Props) {
  const [view, setView] = useState<string>("all");
  const [me, setMeState] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  useEffect(() => {
    const saved = getMe(token);
    setMeState(saved);
    if (saved) setView(saved);
  }, [token]);

  const generate = async (rules: boolean) => {
    setGenError(null);
    try {
      const q = rules ? "?mode=rules" : provider ? `?provider=${provider}` : "";
      const p = api(`/api/trips/${token}/checklist${q}`, { method: "POST" }, getOwnerKey(token));
      setTimeout(refresh, 800);
      await p;
    } catch (e) {
      setGenError((e as ApiError).message);
    } finally {
      refresh();
    }
  };

  const running = data.checklistJob.status === "running";
  const people: { id: string; name: string }[] = [{ id: COMMON, name: "공용" }, ...data.travelers.map((t) => ({ id: t.id, name: t.name }))];
  const visible = data.checklist.filter((i) =>
    view === "all" ? true : view === COMMON ? i.travelerId === null : i.travelerId === view || i.travelerId === null,
  );

  return (
    <div className="stack" style={{ marginTop: 8 }}>
      {owner && <TravelersEditor data={data} token={token} onSaved={refresh} online={online} />}

      {owner && (
        <div className="card">
          <div className="row">
            <div style={{ flex: 1, minWidth: 200 }}>
              <b>준비물 체크리스트 {data.checklist.length ? "다시 만들기" : "만들기"}</b>
              <div className="small muted">기본 목록은 여행지 전압·플러그, 날씨, 동승자 연령대 규칙으로 바로 만듭니다.{aiAvailable && " AI는 검색으로 여행지 특성을 더 반영합니다."} 다시 만들어도 체크 상태와 직접 추가한 항목은 유지돼요.</div>
            </div>
            <div className="row">
              <button className={`btn ${aiAvailable ? "secondary" : ""}`} onClick={() => generate(true)} disabled={running || data.travelers.length === 0 || !online}
                title="여행지 정보표·날씨·연령대 규칙으로 즉시 생성 (AI 미사용)">
                {running ? <><span className="spinner" /> 생성 중…</> : "기본 목록으로 만들기"}
              </button>
              {aiAvailable && (
                <button className="btn" onClick={() => generate(false)} disabled={running || data.travelers.length === 0 || !online}>
                  AI로 만들기
                </button>
              )}
            </div>
          </div>
          {data.travelers.length === 0 && <div className="small muted" style={{ marginTop: 6 }}>먼저 동승자를 등록하고 저장하세요.</div>}
          {(genError || data.checklistJob.status === "error") && (
            <div className="alert error" style={{ marginTop: 10 }}>체크리스트 생성 실패: {genError ?? data.checklistJob.error}</div>
          )}
        </div>
      )}

      {!owner && running && <div className="alert info"><span className="spinner" /> 준비물 체크리스트를 만드는 중이에요…</div>}

      {data.checklistMeta && data.checklistMeta.facts.length > 0 && (
        <details className="card" open={data.checklist.length > 0 && !me}>
          <summary>여행지 기본 정보</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            {data.checklistMeta.facts.map((f, i) => (
              <div key={i}>
                <b className="small">{f.label}</b>
                <div className="small">{f.value}</div>
                <Sources sources={f.sources} />
              </div>
            ))}
            {data.checklistMeta.notes.length > 0 && (
              <div className="alert warn"><ul style={{ margin: 0 }}>{data.checklistMeta.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></div>
            )}
          </div>
        </details>
      )}

      {data.travelers.length > 0 && (
        <div className="card">
          <div className="field">
            <label htmlFor="me">나는 누구인가요? (이 기기에만 저장)</label>
            <select id="me" className="select" value={me ?? ""}
              onChange={(e) => { const v = e.target.value || null; setMe(token, v); setMeState(v); setView(v ?? "all"); }}>
              <option value="">선택 안 함</option>
              {data.travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div className="person-tabs">
            <button className={`btn small ${view === "all" ? "" : "secondary"}`} onClick={() => setView("all")}>전체</button>
            {people.map((p) => (
              <button key={p.id} className={`btn small ${view === p.id ? "" : "secondary"}`} onClick={() => setView(p.id)}>
                {p.name}{p.id === me ? " (나)" : ""} <Progress items={data.checklist.filter((i) => (i.travelerId ?? COMMON) === p.id)} compact />
              </button>
            ))}
          </div>
        </div>
      )}

      {data.checklist.length === 0 ? (
        !owner && <p className="muted">아직 준비물 체크리스트가 없어요.</p>
      ) : (
        <Groups items={visible} data={data} owner={owner} mutate={mutate} view={view} />
      )}

      {data.checklist.length > 0 && <AddItem people={people} defaultTarget={view === "all" ? COMMON : view} mutate={mutate} />}
    </div>
  );
}

function Progress({ items, compact }: { items: ChecklistItem[]; compact?: boolean }) {
  if (!items.length) return null;
  const done = items.filter((i) => i.checked).length;
  if (compact) return <span style={{ opacity: 0.8, fontWeight: 400 }}>{done}/{items.length}</span>;
  return (
    <div className="row" style={{ flexWrap: "nowrap" }}>
      <div className="progress" style={{ flex: 1 }}><i style={{ width: `${(done / items.length) * 100}%` }} /></div>
      <span className="small muted">{done}/{items.length}</span>
    </div>
  );
}

function Groups({ items, data, owner, mutate, view }: { items: ChecklistItem[]; data: Snapshot; owner: boolean; mutate: (op: PendingOp) => void; view: string }) {
  const names = useMemo(() => new Map(data.travelers.map((t) => [t.id, t.name])), [data.travelers]);
  const sections = useMemo(() => {
    // 전체 보기에서는 사람별로, 개인 보기에서는 분류별로 묶는다
    const m = new Map<string, ChecklistItem[]>();
    for (const i of items) {
      const key = view === "all" ? (i.travelerId ? names.get(i.travelerId) ?? "기타" : "공용") : i.travelerId ? i.category : `공용 · ${i.category}`;
      m.set(key, [...(m.get(key) ?? []), i]);
    }
    return [...m.entries()];
  }, [items, view, names]);

  return (
    <>
      <Progress items={items} />
      {sections.map(([title, list]) => (
        <section key={title} className="card">
          <div className="row" style={{ marginBottom: 4 }}><b>{title}</b><span className="spacer" /><Progress items={list} compact /></div>
          {list.map((i) => (
            <label key={i.id} className={`check ${i.checked ? "done" : ""}`}>
              <input type="checkbox" checked={i.checked} onChange={(e) => mutate({ kind: "check", itemId: i.id, checked: e.target.checked })} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="label">{i.label}</span>
                  {i.priority === "essential" && <span className="badge bad">필수</span>}
                  {i.source === "user" && <span className="badge gray">직접 추가</span>}
                  {i.source === "ai" && <span className="badge">AI</span>}
                </div>
                {i.reason && <div className="small muted">{i.reason}</div>}
                {view === "all" && <div className="small muted">{i.category}</div>}
              </div>
              {(i.source === "user" || owner) && (
                <button className="btn ghost small" aria-label="삭제"
                  onClick={(e) => { e.preventDefault(); if (confirm(`'${i.label}' 항목을 삭제할까요?`)) mutate({ kind: "deleteItem", itemId: i.id }); }}>✕</button>
              )}
            </label>
          ))}
        </section>
      ))}
    </>
  );
}

function AddItem({ people, defaultTarget, mutate }: { people: { id: string; name: string }[]; defaultTarget: string; mutate: (op: PendingOp) => void }) {
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState(defaultTarget);
  useEffect(() => setTarget(defaultTarget), [defaultTarget]);
  const add = () => {
    if (!label.trim()) return;
    mutate({ kind: "addItem", id: crypto.randomUUID(), travelerId: target === COMMON ? null : target, category: "직접 추가", label: label.trim() });
    setLabel("");
  };
  return (
    <div className="card">
      <b className="small">준비물 직접 추가</b>
      <div className="row" style={{ marginTop: 6, flexWrap: "nowrap" }}>
        <select className="select" style={{ width: 110 }} value={target} onChange={(e) => setTarget(e.target.value)}>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="예: 셀카봉" maxLength={100}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) add(); }} />
        <button className="btn small" onClick={add} disabled={!label.trim()}>추가</button>
      </div>
    </div>
  );
}

export function TravelersEditor({ data, token, onSaved, online }: { data: Snapshot; token: string; onSaved: () => void; online: boolean }) {
  const [list, setList] = useState<Traveler[]>(data.travelers);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) setList(data.travelers);
  }, [data.travelers, dirty]);

  const edit = (fn: (l: Traveler[]) => Traveler[]) => {
    setList(fn);
    setDirty(true);
  };
  const save = async () => {
    if (list.some((t) => !t.name.trim())) return setErr("이름을 입력하세요.");
    setSaving(true);
    setErr(null);
    try {
      await api(`/api/trips/${token}/travelers`, { method: "PUT", body: JSON.stringify({ travelers: list.map((t) => ({ ...t, name: t.name.trim() })) }) }, getOwnerKey(token));
      setDirty(false);
      onSaved();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card stack">
      <div className="row"><b>동승자</b><span className="small muted">본인 포함, 함께 가는 사람</span></div>
      {list.map((t) => (
        <div key={t.id} className="edit-block">
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input className="input" placeholder="이름" value={t.name} maxLength={40}
              onChange={(e) => edit((l) => l.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)))} />
            <select className="select" style={{ maxWidth: 170 }} value={t.ageGroup}
              onChange={(e) => edit((l) => l.map((x) => (x.id === t.id ? { ...x, ageGroup: e.target.value as AgeGroup } : x)))}>
              {AGE_GROUPS.map((g) => <option key={g} value={g}>{AGE_GROUP_LABEL[g]}</option>)}
            </select>
            <button className="btn ghost small" aria-label="삭제" onClick={() => edit((l) => l.filter((x) => x.id !== t.id))}>✕</button>
          </div>
          <input className="input" style={{ marginTop: 6 }} placeholder="참고 (선택: 알레르기, 복용 약, 휠체어 등)" value={t.note ?? ""} maxLength={200}
            onChange={(e) => edit((l) => l.map((x) => (x.id === t.id ? { ...x, note: e.target.value || null } : x)))} />
        </div>
      ))}
      <div className="row">
        <button className="btn secondary small" onClick={() => edit((l) => [...l, { id: crypto.randomUUID(), name: "", ageGroup: "adult", note: null }])}>+ 동승자 추가</button>
        <span className="spacer" />
        {dirty && <button className="btn small" onClick={save} disabled={saving || !online}>{saving ? "저장 중…" : "동승자 저장"}</button>}
      </div>
      {dirty && data.checklist.length > 0 && <div className="small muted">동승자를 바꿨다면 저장 후 체크리스트를 다시 만드세요. 삭제한 사람의 준비물은 함께 지워집니다.</div>}
      {err && <div className="alert error">{err}</div>}
    </div>
  );
}
