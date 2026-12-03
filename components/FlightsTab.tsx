"use client";

import type { Snapshot } from "@/lib/client/store";
import type { AirportGuide, Flight, FlightEndpoint, FlightVerification } from "@/lib/types";
import { Sources } from "./Sources";
import { AIRPORTS, flightStatusUrl } from "@/lib/airports";

const VERIFY: Record<FlightVerification["status"], [string, string]> = {
  match: ["ok", "운항 정보 일치"],
  mismatch: ["bad", "조회 결과와 다름"],
  not_found: ["bad", "운항 정보 없음"],
  unverified: ["gray", "미확인"],
};

function when(e: FlightEndpoint) {
  if (e.localDateTime) {
    const [d, t] = e.localDateTime.split("T");
    return { time: t?.slice(0, 5) ?? "", date: d };
  }
  return { time: e.timeAsWritten ?? "--:--", date: "날짜 미확정" };
}

export function FlightsTab({ data, owner, onEnrich }: { data: Snapshot; owner: boolean; onEnrich: (() => void) | null }) {
  const flights = data.plan.flights;
  if (flights.length === 0) {
    return <p className="muted" style={{ marginTop: 16 }}>등록된 항공편이 없습니다.{owner && " ‘일정’ 탭의 ‘일정·항공 수정’에서 추가할 수 있어요."}</p>;
  }
  const notChecked = flights.some((f) => !f.verification);
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      {onEnrich && notChecked && data.enrich.status !== "running" && owner && (
        <div className="alert info row">
          <span>아직 운항 정보 대조와 공항 안내가 없는 항공편이 있어요.</span>
          <button className="btn small secondary" onClick={onEnrich}>지금 만들기</button>
        </div>
      )}
      {flights.map((f) => <FlightCard key={f.id} f={f} />)}
      <p className="small muted">
        표시된 편명·시간은 입력한 예약 내역 그대로입니다. 운항 시간은 항공사 사정으로 바뀔 수 있으니 출발 전 항공사 앱이나 예약 확인 메일을 다시 확인하세요.
      </p>
    </div>
  );
}

function FlightCard({ f }: { f: Flight }) {
  const dep = when(f.departure);
  const arr = when(f.arrival);
  const v = f.verification;
  return (
    <article className="card">
      <div className="row">
        <b style={{ fontSize: 18 }}>{f.flightNumber ?? "편명 미상"}</b>
        {f.airline && <span className="muted">{f.airline}</span>}
        <span className="spacer" />
        {v ? <span className={`badge ${VERIFY[v.status][0]}`}>{VERIFY[v.status][1]}</span> : <span className="badge gray">대조 전</span>}
      </div>

      <div className="flight-legs">
        <div>
          <div className="code">{f.departure.airportIata ?? "???"}</div>
          <div className="small">{f.departure.airportName ?? f.departure.city ?? ""}</div>
          <div><b>{dep.time}</b> <span className="small muted">{dep.date}</span></div>
          <div className="small">터미널: {f.departure.terminal ? `T${f.departure.terminal.replace(/^T/i, "")}` : <span className="muted">미상</span>}</div>
        </div>
        <div className="arrow">✈</div>
        <div className="end">
          <div className="code">{f.arrival.airportIata ?? "???"}</div>
          <div className="small">{f.arrival.airportName ?? f.arrival.city ?? ""}</div>
          <div><b>{arr.time}</b> <span className="small muted">{arr.date}</span></div>
          <div className="small">터미널: {f.arrival.terminal ? `T${f.arrival.terminal.replace(/^T/i, "")}` : <span className="muted">미상</span>}</div>
        </div>
      </div>
      {f.bookingRef && <div className="small">예약번호: <b>{f.bookingRef}</b></div>}
      <div className="row small" style={{ marginTop: 6, gap: 12 }}>
        {f.flightNumber && <a href={flightStatusUrl(f.flightNumber)} target="_blank" rel="noopener noreferrer">실시간 운항 상태 ↗</a>}
        {[f.departure.airportIata, f.arrival.airportIata].map((c) => c && AIRPORTS[c.toUpperCase()] ? (
          <a key={c} href={AIRPORTS[c.toUpperCase()].url} target="_blank" rel="noopener noreferrer">{AIRPORTS[c.toUpperCase()].name} 공식 안내 ↗</a>
        ) : null)}
      </div>

      {v && v.status !== "match" && v.details.length > 0 && (
        <div className={`alert ${v.status === "unverified" ? "info" : "warn"}`} style={{ marginTop: 8 }}>
          <ul style={{ margin: 0 }}>{v.details.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
      {v && v.status === "match" && (
        <div className="small muted" style={{ marginTop: 6 }}>
          {v.method === "flight_api" ? "항공편 조회 API" : "웹 검색"}로 대조 ({new Date(v.checkedAt).toLocaleDateString("ko-KR")}) · {v.details[0]}
        </div>
      )}
      {v && <div style={{ marginTop: 4 }}><Sources sources={v.sources} /></div>}

      {f.sourceQuote && (
        <details style={{ marginTop: 10 }}>
          <summary className="small">원문 보기</summary>
          <div className="quote">{f.sourceQuote}</div>
        </details>
      )}

      {(f.departureGuide || f.arrivalGuide) && (
        <div className="grid2" style={{ marginTop: 12 }}>
          {f.departureGuide && <Guide title="출발 공항" g={f.departureGuide} />}
          {f.arrivalGuide && <Guide title="도착 공항" g={f.arrivalGuide} />}
        </div>
      )}
    </article>
  );
}

function Guide({ title, g }: { title: string; g: AirportGuide }) {
  return (
    <div className="edit-block">
      <div className="row"><b>{title}</b><span className="badge">AI 안내</span></div>
      <div className="small" style={{ marginTop: 4 }}>
        {g.airportName} ({g.airportIata}){g.terminal ? ` · 터미널 ${g.terminal}` : ""}
      </div>
      {g.terminalInfo && <p className="small" style={{ margin: "6px 0" }}>{g.terminalInfo}</p>}
      {g.tips.length > 0 && <ul className="small" style={{ margin: "6px 0", paddingLeft: 18 }}>{g.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>}
      <Sources sources={g.sources} />
    </div>
  );
}
