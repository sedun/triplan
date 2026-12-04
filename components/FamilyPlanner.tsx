"use client";

import { useState } from "react";
import { api, ApiError, getOwnerKey, type Snapshot } from "@/lib/client/store";
import type { FamilyProfile } from "@/lib/types";
import { TravelersEditor } from "./ChecklistTab";

const INTERESTS = ["자연·공원", "동물원·수족관", "테마파크", "박물관·체험", "놀이터·키즈카페", "맛집", "쇼핑", "온천·스파", "야경", "역사·문화"];

function defaults(d: Snapshot): FamilyProfile {
  const young = d.travelers.some((t) => t.ageGroup === "infant" || t.ageGroup === "child");
  const infant = d.travelers.some((t) => t.ageGroup === "infant");
  const senior = d.travelers.some((t) => t.ageGroup === "senior");
  return {
    pace: young || senior ? "relaxed" : "normal",
    dayStart: "09:00",
    dayEnd: young ? "19:30" : "21:00",
    napWindow: infant ? "13:00-15:00" : null,
    stroller: infant,
    mobility: senior ? "limited" : "none",
    transport: "transit",
    lodging: null,
    interests: [],
    notes: null,
  };
}

type Props = {
  data: Snapshot;
  token: string;
  online: boolean;
  aiAvailable: boolean;
  provider: string | null;
  onChanged: () => void;
};

/** 가족 여행 조건 (질문 몇 개) → AI 일정안 생성 */
export function FamilyPlanner({ data, token, online, aiAvailable, provider, onChanged }: Props) {
  const saved = data.plan.family ?? null;
  const [open, setOpen] = useState(!saved);
  const [f, setF] = useState<FamilyProfile>(saved ?? defaults(data));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const running = data.planJob?.status === "running";
  const set = (p: Partial<FamilyProfile>) => setF((x) => ({ ...x, ...p }));

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/trips/${token}`, { method: "PUT", body: JSON.stringify({ plan: { ...data.plan, family: f } }) }, getOwnerKey(token));
      onChanged();
      return true;
    } catch (e) {
      setErr((e as ApiError).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    if (!(await save())) return;
    setOpen(false);
    setErr(null);
    try {
      const p = api(`/api/trips/${token}/plan${provider ? `?provider=${provider}` : ""}`, { method: "POST" }, getOwnerKey(token));
      setTimeout(onChanged, 800);
      await p;
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      onChanged();
    }
  };

  const missing = [
    !data.plan.startDate || !data.plan.endDate ? "여행 날짜 (‘일정·항공 수정’에서 입력)" : null,
    data.travelers.length === 0 ? "동승자" : null,
  ].filter(Boolean);

  return (
    <section className="card stack" style={{ marginTop: 12 }}>
      <div className="row">
        <b>👨‍👩‍👧 가족 맞춤 일정</b>
        <span className="spacer" />
        {saved && !open && <button className="btn ghost small" onClick={() => setOpen(true)}>조건 수정</button>}
      </div>

      {!open && saved && (
        <div className="small muted">
          {{ relaxed: "여유롭게", normal: "보통", packed: "빡빡하게" }[saved.pace]} · {saved.dayStart}–{saved.dayEnd}
          {saved.napWindow && ` · 낮잠 ${saved.napWindow}`}{saved.stroller && " · 유모차"}
          {saved.mobility !== "none" && " · 이동 배려"} · {{ transit: "대중교통", car: "렌터카", taxi: "택시", walk: "도보" }[saved.transport]}
          {saved.lodging && ` · 숙소 ${saved.lodging}`}
        </div>
      )}

      {open && (
        <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>
            확정된 항공편·예약 일정은 그대로 두고, 빈 시간을 이 조건에 맞춰 채운 일정안을 만들어요. 일정안은 확인 후 적용할 때만 반영돼요.
          </p>
          <TravelersEditor data={data} token={token} onSaved={onChanged} online={online} />

          <div className="field">
            <label>여행 속도</label>
            <div className="row">
              {([["relaxed", "여유롭게 (하루 2~3곳)"], ["normal", "보통 (3~4곳)"], ["packed", "빡빡하게 (5곳+)"]] as const).map(([k, l]) => (
                <button key={k} type="button" className={`btn small ${f.pace === k ? "" : "secondary"}`} onClick={() => set({ pace: k })}>{l}</button>
              ))}
            </div>
          </div>

          <div className="grid2">
            <div className="field">
              <label>하루 일과</label>
              <div className="row">
                <input type="time" className="input" style={{ width: 120 }} value={f.dayStart} onChange={(e) => set({ dayStart: e.target.value })} />
                ~
                <input type="time" className="input" style={{ width: 120 }} value={f.dayEnd} onChange={(e) => set({ dayEnd: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <label>
                <input type="checkbox" checked={Boolean(f.napWindow)} onChange={(e) => set({ napWindow: e.target.checked ? "13:00-15:00" : null })} /> 낮잠·휴식 시간
              </label>
              {f.napWindow && (
                <div className="row">
                  <input type="time" className="input" style={{ width: 120 }} value={f.napWindow.split("-")[0]}
                    onChange={(e) => set({ napWindow: `${e.target.value}-${f.napWindow!.split("-")[1]}` })} />
                  ~
                  <input type="time" className="input" style={{ width: 120 }} value={f.napWindow.split("-")[1]}
                    onChange={(e) => set({ napWindow: `${f.napWindow!.split("-")[0]}-${e.target.value}` })} />
                </div>
              )}
            </div>
          </div>

          <div className="grid2">
            <div className="field">
              <label>이동 수단</label>
              <select className="select" value={f.transport} onChange={(e) => set({ transport: e.target.value as FamilyProfile["transport"] })}>
                <option value="transit">대중교통</option>
                <option value="car">렌터카</option>
                <option value="taxi">택시 위주</option>
                <option value="walk">도보 위주</option>
              </select>
            </div>
            <div className="field">
              <label>이동 배려</label>
              <select className="select" value={f.mobility} onChange={(e) => set({ mobility: e.target.value as FamilyProfile["mobility"] })}>
                <option value="none">특별히 없음</option>
                <option value="limited">오래 걷기 어려운 분이 있음</option>
                <option value="wheelchair">휠체어 이용</option>
              </select>
            </div>
          </div>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={f.stroller} onChange={(e) => set({ stroller: e.target.checked })} /> 유모차를 가져가요
          </label>

          <div className="field">
            <label>숙소 (이름이나 지역)</label>
            <input className="input" placeholder="예: 난바역 근처 OO호텔" value={f.lodging ?? ""} maxLength={200}
              onChange={(e) => set({ lodging: e.target.value || null })} />
          </div>

          <div className="field">
            <label>관심사 (여러 개 선택)</label>
            <div className="row" style={{ gap: 6 }}>
              {INTERESTS.map((x) => {
                const on = f.interests.includes(x);
                return (
                  <button key={x} type="button" className={`btn small ${on ? "" : "secondary"}`}
                    onClick={() => set({ interests: on ? f.interests.filter((y) => y !== x) : [...f.interests, x] })}>{x}</button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <label>그 밖에 (선택)</label>
            <textarea className="textarea" style={{ minHeight: 60 }} maxLength={500} placeholder="예: 아이가 기차를 좋아해요, 매운 음식은 피하고 싶어요"
              value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value || null })} />
          </div>
        </div>
      )}

      {err && <div className="alert error" style={{ whiteSpace: "pre-wrap" }}>{err}</div>}
      {data.planJob?.status === "error" && !err && <div className="alert error">일정 생성 실패: {data.planJob.error}</div>}
      {missing.length > 0 && <div className="alert warn small">일정을 만들려면 먼저 입력하세요: {missing.join(", ")}</div>}

      <div className="row">
        {open && <button className="btn secondary" onClick={save} disabled={busy || !online}>조건 저장</button>}
        {aiAvailable ? (
          <button className="btn" onClick={generate} disabled={busy || running || !online || missing.length > 0}>
            {running ? <><span className="spinner" /> 일정 짜는 중… (1~3분)</> : data.plan.proposal ? "일정안 다시 만들기" : "AI로 일정안 만들기"}
          </button>
        ) : (
          <span className="small muted">AI 일정안은 서버에 AI 키(Claude 또는 유료 Gemini)가 있어야 만들 수 있어요.</span>
        )}
      </div>
    </section>
  );
}
