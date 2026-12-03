"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PlanEditor, planProblems } from "@/components/PlanEditor";
import { api, ApiError, rememberTrip, setOwnerKey } from "@/lib/client/store";
import { themeFor } from "@/lib/themes";
import { ProviderSelect, useProviders } from "@/lib/client/useProviders";
import { GeminiWeb } from "@/components/GeminiWeb";
import type { TripPlan } from "@/lib/types";

type UrlResult = { url: string; ok: boolean; reason?: string };
type Attach = { id: string; file: File; preview: string | null };

const MAX_EDGE = 2000;

/** 큰 사진은 업로드 전에 줄인다 (서버리스 요청 크기 제한 대비). 글씨가 읽히도록 2000px 유지 */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
}

export default function NewTrip() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [urls, setUrls] = useState("");
  const [files, setFiles] = useState<Attach[]>([]);
  const [drag, setDrag] = useState(false);
  const [phase, setPhase] = useState<"input" | "extracting" | "review" | "saving">("input");
  const [error, setError] = useState<string | null>(null);
  const [urlResults, setUrlResults] = useState<UrlResult[]>([]);
  const [plan, setPlan] = useState<TripPlan | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [elapsed, setElapsed] = useState(0);
  const providers = useProviders();
  const [provider, setProvider] = useState<string | null>(null);
  const [modeChoice, setMode] = useState<"ai" | "web" | "manual" | null>(null);
  const mode = modeChoice ?? (providers === null ? null : providers.length ? "ai" : "web");
  const activeProvider = mode === "ai" ? (provider ?? providers?.[0]?.id ?? null) : null;

  const toReview = (p: TripPlan) => {
    setPlan(p);
    setError(null);
    setPhase("review");
    window.scrollTo({ top: 0 });
  };
  const startManual = () =>
    toReview({
      title: "",
      summary: null,
      startDate: null,
      endDate: null,
      destinations: [{ countryCode: "", countryName: "", city: null }],
      flights: [],
      days: [{ dayNumber: 1, date: null, title: null, items: [] }],
      route: null,
      missingInfo: [],
      inputWarnings: [],
    });

  useEffect(() => {
    if (phase !== "extracting") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const addFiles = async (list: FileList | File[]) => {
    const accepted = [...list].filter((f) => f.type.startsWith("image/") || f.type === "application/pdf");
    const prepared = await Promise.all(
      accepted.map(async (f) => {
        const file = await shrinkImage(f);
        return { id: crypto.randomUUID(), file, preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null };
      }),
    );
    setFiles((cur) => [...cur, ...prepared].slice(0, 8));
  };

  const extract = async () => {
    setError(null);
    setUrlResults([]);
    if (!text.trim() && !urls.trim() && files.length === 0) {
      setError("일정표 텍스트, URL, 이미지/PDF 중 하나 이상을 입력하세요.");
      return;
    }
    const big = files.find((f) => f.file.size > 4 * 1024 * 1024);
    if (big) {
      setError(`'${big.file.name}' 파일이 4MB를 넘습니다. 페이지를 나눠 캡처하거나 용량을 줄여 주세요.`);
      return;
    }
    setPhase("extracting");
    const fd = new FormData();
    fd.set("text", text);
    fd.set("urls", urls);
    if (activeProvider) fd.set("provider", activeProvider);
    files.forEach((f) => fd.append("files", f.file));
    try {
      const res = await fetch("/api/extract", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({ error: `서버 응답을 읽지 못했습니다 (HTTP ${res.status}).` }));
      if (data.urlResults) setUrlResults(data.urlResults);
      if (!res.ok) {
        setError(data.error ?? `추출 실패 (HTTP ${res.status})`);
        setPhase("input");
        return;
      }
      setPlan(data.plan);
      setPhase("review");
      window.scrollTo({ top: 0 });
    } catch {
      setError("서버에 연결할 수 없습니다. 인터넷 연결을 확인하세요.");
      setPhase("input");
    }
  };

  const save = async () => {
    if (!plan) return;
    const problems = planProblems(plan);
    if (problems.length) {
      setError(problems.join("\n"));
      return;
    }
    setError(null);
    setPhase("saving");
    try {
      const { shareToken, ownerKey } = await api<{ shareToken: string; ownerKey: string }>("/api/trips", {
        method: "POST",
        body: JSON.stringify({ plan, provider: activeProvider }),
      });
      setOwnerKey(shareToken, ownerKey);
      rememberTrip({
        token: shareToken,
        title: plan.title,
        theme: themeFor(plan.destinations.map((d) => d.countryCode)),
        startDate: plan.startDate,
        owner: true,
        savedAt: new Date().toISOString(),
      });
      router.push(`/t/${shareToken}${mode === "ai" ? "?start=1" : ""}`);
    } catch (e) {
      setError((e as ApiError).message);
      setPhase("review");
    }
  };

  const theme = plan ? themeFor(plan.destinations.map((d) => d.countryCode)) : "world";

  return (
    <div data-theme={theme}>
      <header className="topbar">
        <div className="container">
          <Link href="/" className="logo">Tri<span>plan</span></Link>
          <span className="spacer" />
          <span className="small muted">1단계 · 일정 입력</span>
        </div>
      </header>
      <main className="container stack" style={{ paddingTop: 16, paddingBottom: 60 }}>
        {phase === "input" || phase === "extracting" ? (
          <>
            <div>
              <h1 className="h2">여행 일정 불러오기</h1>
              <p className="muted small" style={{ margin: 0 }}>
                입력한 내용에 적힌 정보만 옮겨 적습니다. 편명·시간·공항은 임의로 채우지 않고, 빠진 값은 다음 화면에서 직접 확인·수정할 수 있어요.
              </p>
            </div>

            {mode && (
              <div className="tabs" role="tablist" style={{ position: "static" }}>
                {([
                  ["ai", "AI 자동 분석", !providers?.length],
                  ["web", "Gemini 웹 (무료)", false],
                  ["manual", "직접 입력", false],
                ] as const).map(([k, label, disabled]) => (
                  <button key={k} role="tab" aria-selected={mode === k} disabled={disabled}
                    className={`tab ${mode === k ? "active" : ""}`} onClick={() => setMode(k)}
                    title={disabled ? "서버에 AI API 키가 없습니다" : undefined}>{label}</button>
                ))}
              </div>
            )}
            {mode === "web" && <p className="small muted" style={{ margin: 0 }}>API 키 없이, 내 Gemini(무료)에 프롬프트를 붙여넣고 답변을 다시 붙여넣는 방식이에요. 결과는 저장 전 원문과 대조해 확인하세요.</p>}
            {mode === "manual" && (
              <div className="card stack">
                <p className="small muted" style={{ margin: 0 }}>AI 없이 항공편과 일정을 직접 입력합니다.</p>
                <div><button className="btn" onClick={startManual}>입력 양식 열기</button></div>
              </div>
            )}

            {mode !== "manual" && <div className="card stack">
              <div className="field">
                <label htmlFor="text">일정표 / 예약 내역 텍스트</label>
                <textarea id="text" className="textarea" rows={8} value={text} onChange={(e) => setText(e.target.value)}
                  placeholder={"여행사 일정표, 항공권 예약 확인 메일 내용을 그대로 붙여넣으세요.\n예) KE723 인천(ICN) 2026-03-14 09:10 → 오사카 간사이(KIX) 11:05 ..."} />
              </div>
              <div className="field">
                <label htmlFor="urls">일정표 URL (여러 개는 줄바꿈으로)</label>
                <textarea id="urls" className="textarea" style={{ minHeight: 70 }} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://..." />
                <span className="small muted">로그인이 필요하거나 자바스크립트로만 보이는 페이지는 읽을 수 없어요. 그런 경우 화면 캡처를 올려 주세요.</span>
              </div>
              {mode === "ai" && <div className="field">
                <label>스크린샷 · PDF (최대 8개)</label>
                <div
                  className={`dropzone ${drag ? "drag" : ""}`}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles(e.dataTransfer.files); }}
                >
                  <div>📎 탭해서 선택하거나 여기로 끌어다 놓으세요</div>
                  <div className="small muted">일정표 캡처, e-티켓, 예약 확인서 (JPG/PNG/WEBP/PDF)</div>
                  <input ref={fileInput} type="file" accept="image/*,application/pdf" multiple hidden
                    onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
                </div>
                {files.length > 0 && (
                  <div className="thumbs">
                    {files.map((f) => (
                      <div key={f.id} className="thumb" title={f.file.name}>
                        {f.preview ? <img src={f.preview} alt={f.file.name} /> : <span>PDF</span>}
                        <button aria-label="제거" onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))}>×</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>}
            </div>}

            {mode === "web" && <GeminiWeb text={text} urls={urls} onPlan={toReview} />}
            {mode === "ai" && providers && providers.length > 0 && (
              <div className="card">
                <ProviderSelect list={providers} value={activeProvider} onChange={setProvider} />
                <div className="small muted" style={{ marginTop: 4 }}>선택한 AI가 이 여행의 추출·경로·준비물 생성에 쓰입니다. 나중에 여행 화면에서 바꿀 수 있어요.</div>
              </div>
            )}
            {urlResults.some((r) => !r.ok) && (
              <div className="alert warn">
                <b>읽지 못한 URL</b>
                <ul>{urlResults.filter((r) => !r.ok).map((r) => <li key={r.url}><code>{r.url}</code> — {r.reason}</li>)}</ul>
              </div>
            )}
            {error && <div className="alert error" style={{ whiteSpace: "pre-wrap" }}>{error}</div>}

            {mode === "ai" && <div className="row">
              <button className="btn" onClick={extract} disabled={phase === "extracting"}>
                {phase === "extracting" ? <><span className="spinner" /> 분석 중… {elapsed}초</> : "일정 분석하기"}
              </button>
              {phase === "extracting" && <span className="small muted">이미지·문서가 많으면 1분 이상 걸릴 수 있어요.</span>}
            </div>}
          </>
        ) : (
          plan && (
            <>
              <div>
                <h1 className="h2">추출 결과 확인</h1>
                <p className="muted small" style={{ margin: 0 }}>
                  원문과 다르거나 빠진 부분을 고친 뒤 저장하세요. 저장하면 추천 경로와 공항 안내를 만들고, 항공편 운항 정보와 대조합니다.
                </p>
              </div>
              {plan.inputWarnings.length > 0 && (
                <div className="alert warn"><b>입력 관련 안내</b><ul>{plan.inputWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
              )}
              {plan.missingInfo.length > 0 && (
                <div className="alert warn"><b>확인이 필요한 정보</b><ul>{plan.missingInfo.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
              )}
              <PlanEditor value={plan} onChange={setPlan} />
              {error && <div className="alert error" style={{ whiteSpace: "pre-wrap" }}>{error}</div>}
              <div className="row">
                <button className="btn secondary" onClick={() => setPhase("input")} disabled={phase === "saving"}>← 입력으로</button>
                <span className="spacer" />
                <button className="btn" onClick={save} disabled={phase === "saving"}>
                  {phase === "saving" ? <><span className="spinner" /> 저장 중…</> : "확인 완료 · 저장"}
                </button>
              </div>
            </>
          )
        )}
      </main>
    </div>
  );
}
