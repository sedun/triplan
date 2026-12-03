"use client";

import type { Flight, FlightEndpoint, ItineraryDay, TripPlan } from "@/lib/types";

const uid = () => crypto.randomUUID();

type Props = { value: TripPlan; onChange: (p: TripPlan) => void };

/** AI가 옮겨 적은 내용을 사용자가 확인·수정하는 편집기. 여기서 확정한 값만 저장된다. */
export function PlanEditor({ value: p, onChange }: Props) {
  const set = (patch: Partial<TripPlan>) => onChange({ ...p, ...patch });

  const setFlight = (id: string, fn: (f: Flight) => Flight) =>
    // 항공편을 고치면 이전 대조 결과·공항 안내는 더 이상 유효하지 않으므로 비운다
    set({ flights: p.flights.map((f) => (f.id === id ? { ...fn(f), verification: null, departureGuide: null, arrivalGuide: null } : f)) });
  const setDay = (n: number, fn: (d: ItineraryDay) => ItineraryDay) =>
    set({ days: p.days.map((d, i) => (i === n ? fn(d) : d)) });

  return (
    <div className="stack">
      <div className="card stack">
        <h3 className="h3">기본 정보</h3>
        <div className="field">
          <label>여행 제목</label>
          <input className="input" value={p.title} onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="grid2">
          <div className="field">
            <label>시작일</label>
            <input type="date" className="input" value={p.startDate ?? ""} onChange={(e) => set({ startDate: e.target.value || null })} />
          </div>
          <div className="field">
            <label>종료일</label>
            <input type="date" className="input" value={p.endDate ?? ""} onChange={(e) => set({ endDate: e.target.value || null })} />
          </div>
        </div>
        <div className="field">
          <label>여행지 (국가코드는 디자인 테마와 준비물 생성에 쓰여요)</label>
          {p.destinations.map((d, i) => (
            <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
              <input className="input" style={{ width: 76 }} maxLength={2} placeholder="JP" value={d.countryCode}
                onChange={(e) => set({ destinations: p.destinations.map((x, j) => (j === i ? { ...x, countryCode: e.target.value.toUpperCase() } : x)) })} />
              <input className="input" placeholder="국가" value={d.countryName}
                onChange={(e) => set({ destinations: p.destinations.map((x, j) => (j === i ? { ...x, countryName: e.target.value } : x)) })} />
              <input className="input" placeholder="도시" value={d.city ?? ""}
                onChange={(e) => set({ destinations: p.destinations.map((x, j) => (j === i ? { ...x, city: e.target.value || null } : x)) })} />
              <button className="btn ghost small" aria-label="삭제" onClick={() => set({ destinations: p.destinations.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <div><button className="btn secondary small" onClick={() => set({ destinations: [...p.destinations, { countryCode: "", countryName: "", city: null }] })}>+ 여행지</button></div>
        </div>
      </div>

      <div className="card stack">
        <div className="row"><h3 className="h3">항공편</h3><span className="spacer" /><span className="small muted">입력에 없던 값은 비어 있어요</span></div>
        {p.flights.length === 0 && <p className="muted small">입력에서 항공편을 찾지 못했습니다. 필요하면 직접 추가하세요.</p>}
        {p.flights.map((f) => (
          <div key={f.id} className="edit-block stack">
            <div className="grid3">
              <div className="field"><label>편명</label>
                <input className="input" value={f.flightNumber ?? ""} placeholder="예: KE723"
                  onChange={(e) => setFlight(f.id, (x) => ({ ...x, flightNumber: e.target.value.replace(/\s/g, "").toUpperCase() || null }))} /></div>
              <div className="field"><label>항공사</label>
                <input className="input" value={f.airline ?? ""} onChange={(e) => setFlight(f.id, (x) => ({ ...x, airline: e.target.value || null }))} /></div>
              <div className="field"><label>예약번호</label>
                <input className="input" value={f.bookingRef ?? ""} onChange={(e) => setFlight(f.id, (x) => ({ ...x, bookingRef: e.target.value || null }))} /></div>
            </div>
            <EndpointEditor label="출발" v={f.departure} onChange={(v) => setFlight(f.id, (x) => ({ ...x, departure: v }))} />
            <EndpointEditor label="도착" v={f.arrival} onChange={(v) => setFlight(f.id, (x) => ({ ...x, arrival: v }))} />
            {f.sourceQuote && <div className="quote">원문: {f.sourceQuote}</div>}
            <div><button className="btn danger small" onClick={() => set({ flights: p.flights.filter((x) => x.id !== f.id) })}>항공편 삭제</button></div>
          </div>
        ))}
        <div>
          <button className="btn secondary small" onClick={() => set({ flights: [...p.flights, emptyFlight()] })}>+ 항공편 추가</button>
        </div>
      </div>

      <div className="card stack">
        <h3 className="h3">일정</h3>
        {p.days.length === 0 && <p className="muted small">입력에서 날짜별 일정을 찾지 못했습니다.</p>}
        {p.days.map((d, di) => (
          <div key={di} className="edit-block stack">
            <div className="grid3">
              <div className="field"><label>일차</label>
                <input type="number" className="input" value={d.dayNumber} min={1}
                  onChange={(e) => setDay(di, (x) => ({ ...x, dayNumber: Number(e.target.value) || 1 }))} /></div>
              <div className="field"><label>날짜</label>
                <input type="date" className="input" value={d.date ?? ""} onChange={(e) => setDay(di, (x) => ({ ...x, date: e.target.value || null }))} /></div>
              <div className="field"><label>제목</label>
                <input className="input" value={d.title ?? ""} onChange={(e) => setDay(di, (x) => ({ ...x, title: e.target.value || null }))} /></div>
            </div>
            {d.items.map((it) => (
              <div key={it.id} className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                <input className="input" style={{ width: 84 }} placeholder="시간" value={it.time ?? ""}
                  onChange={(e) => setDay(di, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, time: e.target.value || null } : y)) }))} />
                <div style={{ flex: 1 }} className="stack">
                  <input className="input" placeholder="일정" value={it.title}
                    onChange={(e) => setDay(di, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, title: e.target.value } : y)) }))} />
                  <input className="input" placeholder="장소 (선택)" value={it.location ?? ""}
                    onChange={(e) => setDay(di, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? { ...y, location: e.target.value || null } : y)) }))} />
                </div>
                <button className="btn ghost small" aria-label="삭제" onClick={() => setDay(di, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }))}>✕</button>
              </div>
            ))}
            <div className="row">
              <button className="btn secondary small" onClick={() => setDay(di, (x) => ({ ...x, items: [...x.items, { id: uid(), time: null, title: "", location: null, description: null }] }))}>+ 일정 항목</button>
              <span className="spacer" />
              <button className="btn danger small" onClick={() => set({ days: p.days.filter((_, j) => j !== di) })}>이 날 삭제</button>
            </div>
          </div>
        ))}
        <div>
          <button className="btn secondary small"
            onClick={() => set({ days: [...p.days, { dayNumber: (p.days.at(-1)?.dayNumber ?? 0) + 1, date: null, title: null, items: [] }] })}>
            + 날짜 추가
          </button>
        </div>
      </div>
    </div>
  );
}

function EndpointEditor({ label, v, onChange }: { label: string; v: FlightEndpoint; onChange: (v: FlightEndpoint) => void }) {
  return (
    <div className="grid3">
      <div className="field"><label>{label} 공항 (IATA)</label>
        <input className="input" maxLength={3} value={v.airportIata ?? ""} placeholder="ICN"
          onChange={(e) => onChange({ ...v, airportIata: e.target.value.toUpperCase() || null })} /></div>
      <div className="field"><label>터미널</label>
        <input className="input" value={v.terminal ?? ""} placeholder="미상"
          onChange={(e) => onChange({ ...v, terminal: e.target.value || null })} /></div>
      <div className="field"><label>{label} 현지 시각</label>
        <input type="datetime-local" className="input" value={v.localDateTime ?? ""}
          onChange={(e) => onChange({ ...v, localDateTime: e.target.value || null, timeAsWritten: e.target.value ? null : v.timeAsWritten })} />
        {!v.localDateTime && v.timeAsWritten && <span className="small muted">원문 표기: {v.timeAsWritten} (날짜 미확정)</span>}
      </div>
    </div>
  );
}

function emptyFlight(): Flight {
  const ep = (): FlightEndpoint => ({ airportIata: null, airportName: null, city: null, terminal: null, localDateTime: null, timeAsWritten: null });
  return { id: uid(), flightNumber: null, airline: null, departure: ep(), arrival: ep(), bookingRef: null, sourceQuote: null, verification: null, departureGuide: null, arrivalGuide: null };
}

/** 저장 전 검증: 사용자가 비워둔 필수 값 */
export function planProblems(p: TripPlan): string[] {
  const out: string[] = [];
  if (!p.title.trim()) out.push("여행 제목을 입력하세요.");
  if (p.destinations.length === 0 || p.destinations.some((d) => !/^[A-Z]{2}$/.test(d.countryCode)))
    out.push("여행지 국가코드(영문 2자리, 예: JP)를 확인하세요.");
  p.days.forEach((d) => d.items.forEach((i) => { if (!i.title.trim()) out.push(`${d.dayNumber}일차에 비어 있는 일정 항목이 있습니다.`); }));
  return [...new Set(out)];
}
