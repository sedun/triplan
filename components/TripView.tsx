"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, getOwnerKey, setOwnerKey } from "@/lib/client/store";
import { useTrip } from "@/lib/client/useTrip";
import { THEMES, type ThemeKey } from "@/lib/themes";
import { ItineraryTab } from "./ItineraryTab";
import { FlightsTab } from "./FlightsTab";
import { ChecklistTab } from "./ChecklistTab";
import { ShareTab } from "./ShareTab";
import { ProviderSelect, useServerConfig } from "@/lib/client/useProviders";

type Tab = "itinerary" | "flights" | "checklist" | "share";

export function TripView({ token }: { token: string }) {
  const search = useSearchParams();
  const [keyReady, setKeyReady] = useState(false);

  // 편집 링크(#key=...)로 들어온 경우: 키를 이 기기에 저장하고 주소창에서 지운다
  useEffect(() => {
    const m = location.hash.match(/key=([\w-]+)/);
    if (m) {
      setOwnerKey(token, m[1]);
      history.replaceState(null, "", location.pathname + location.search);
    }
    setKeyReady(true);
  }, [token]);

  if (!keyReady) return null;
  return <TripInner token={token} autoStart={search.get("start") === "1"} />;
}

function TripInner({ token, autoStart }: { token: string; autoStart: boolean }) {
  const t = useTrip(token);
  const [tab, setTab] = useState<Tab>("itinerary");
  const [jobError, setJobError] = useState<string | null>(null);
  const started = useRef(false);
  const cfg = useServerConfig();
  const providers = cfg?.providers ?? null;
  const canEnrich = Boolean(cfg && (cfg.providers.length > 0 || cfg.flightApi));
  const [engine, setEngine] = useState<string | null>(null);
  const d = t.data;
  const owner = Boolean(d?.isOwner);
  // 직접 고른 AI → 이 여행에 저장된 AI(서버에 키가 있을 때) → 서버 기본 AI
  const aiEngine =
    engine ?? (d?.aiProvider && providers?.some((p) => p.id === d.aiProvider) ? d.aiProvider : providers?.[0]?.id ?? null);

  const runEnrich = async () => {
    setJobError(null);
    try {
      const p = api("/api/trips/" + token + "/enrich" + (aiEngine ? `?provider=${aiEngine}` : ""), { method: "POST" }, getOwnerKey(token));
      setTimeout(() => void t.refresh(), 800); // '생성 중' 상태를 바로 표시
      await p;
    } catch (e) {
      setJobError((e as ApiError).message);
    } finally {
      void t.refresh();
    }
  };

  useEffect(() => {
    if (!autoStart || started.current || !d || !owner || !cfg) return;
    started.current = true;
    history.replaceState(null, "", location.pathname);
    if (d.enrich.status === "idle" && canEnrich) void runEnrich();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, d, owner, canEnrich]);

  if (t.loadError && !d) {
    return (
      <main className="container" style={{ padding: "60px 16px", textAlign: "center" }}>
        <h1 className="h2">여행을 열 수 없어요</h1>
        <p className="muted">{t.loadError}</p>
        <Link href="/" className="btn">처음으로</Link>
      </main>
    );
  }
  if (!d) {
    return (
      <main className="container" style={{ padding: "60px 16px", textAlign: "center" }}>
        {t.online ? <><span className="spinner" /> 불러오는 중…</> : <p className="muted">오프라인이며 이 기기에 저장된 사본이 없습니다. 인터넷에 연결된 상태에서 한 번 열어주세요.</p>}
      </main>
    );
  }

  const theme = THEMES[d.theme as ThemeKey] ?? THEMES.world;
  const plan = d.plan;
  const stepDone = [plan.flights.length > 0 || plan.days.some((x) => x.items.length > 0), d.checklist.length > 0, d.memos.length > 0];

  return (
    <div data-theme={d.theme}>
      <header className="topbar">
        <div className="container">
          <Link href="/" className="logo">Tri<span>plan</span></Link>
          <span className="spacer" />
          {owner ? <span className="badge">편집 권한</span> : <span className="badge gray">동승자 보기</span>}
        </div>
      </header>

      <section className="hero">
        <div className="container">
          <span className="motif" aria-hidden>{theme.motif}</span>
          <span className="chip">{theme.name} 테마</span>
          <h1>{plan.title}</h1>
          <div className="meta">
            {(plan.startDate || plan.endDate) && <span>📅 {plan.startDate ?? "?"} ~ {plan.endDate ?? "?"}</span>}
            {plan.destinations.length > 0 && <span>📍 {plan.destinations.map((x) => x.city ?? x.countryName).join(" · ")}</span>}
            {d.travelers.length > 0 && <span>👥 {d.travelers.map((x) => x.name).join(", ")}</span>}
          </div>
          {plan.summary && <p style={{ margin: "10px 0 0", opacity: 0.95, fontSize: 14 }}>{plan.summary}</p>}
        </div>
      </section>

      <main className="container" style={{ paddingBottom: 80 }}>
        {owner && providers && providers.length > 0 && (
          <div className="row" style={{ marginTop: 12 }}>
            <ProviderSelect list={providers} value={aiEngine} onChange={setEngine} compact />
            {providers.length > 1 && <span className="small muted">경로·준비물을 다시 만들 때 사용할 AI</span>}
          </div>
        )}
        {owner && (
          <div className="steps">
            {[
              ["1단계", "일정·항공", "itinerary"],
              ["2단계", "동승자·준비물", "checklist"],
              ["3단계", "메모·공유", "share"],
            ].map(([n, label, target], i) => (
              <button key={n} className={`step ${stepDone[i] ? "done" : ""} ${tab === target ? "active" : ""}`} onClick={() => setTab(target as Tab)}>
                <b>{stepDone[i] ? "✓ " : ""}{n}</b>{label}
              </button>
            ))}
          </div>
        )}

        <nav className="tabs" role="tablist">
          {([
            ["itinerary", "일정"],
            ["flights", `항공${plan.flights.length ? ` ${plan.flights.length}` : ""}`],
            ["checklist", "준비물"],
            ["share", "공유"],
          ] as [Tab, string][]).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{label}</button>
          ))}
        </nav>

        {(d.enrich.status === "running" || jobError || (canEnrich && d.enrich.status === "error")) && (
          <div className={`alert ${d.enrich.status === "running" ? "info" : "error"}`} style={{ marginTop: 8 }}>
            {d.enrich.status === "running" ? (
              <span className="row"><span className="spinner" /> 추천 경로·공항 안내를 만들고 항공편을 대조하는 중… (1~3분)</span>
            ) : (
              <div className="row">
                <span>경로·항공 정보 생성 실패: {jobError ?? d.enrich.error}</span>
                {owner && canEnrich && <button className="btn small secondary" onClick={runEnrich}>다시 시도</button>}
              </div>
            )}
          </div>
        )}

        {tab === "itinerary" && <ItineraryTab data={d} owner={owner} token={token} mutate={t.mutate} onEnrich={canEnrich ? runEnrich : null} aiAvailable={Boolean(providers?.length)} onSaved={t.refresh}
          online={t.online} provider={aiEngine} partners={cfg?.partners ?? []} />}
        {tab === "flights" && <FlightsTab data={d} owner={owner} onEnrich={canEnrich ? runEnrich : null} />}
        {tab === "checklist" && <ChecklistTab data={d} owner={owner} token={token} mutate={t.mutate} refresh={t.refresh} online={t.online} provider={aiEngine} aiAvailable={Boolean(providers?.length)} />}
        {tab === "share" && <ShareTab data={d} owner={owner} token={token} />}
      </main>

      {(!t.online || t.pending > 0) && (
        <div className="status-bar" role="status">
          {!t.online ? "📴 오프라인 — 저장된 사본을 보는 중" : "⏳ 변경 사항 전송 중"}
          {t.pending > 0 && ` · 대기 ${t.pending}건`}
        </div>
      )}
    </div>
  );
}
