"use client";

import { useState } from "react";
import type { TripPlan } from "@/lib/types";

const GEMINI_URL = "https://gemini.google.com/app";

type Props = {
  text: string;
  urls: string;
  onPlan: (plan: TripPlan) => void;
};

/**
 * API 키 없이 사용자의 Gemini 웹(무료)을 이용하는 흐름:
 * ① 서버가 만든 프롬프트 복사 → ② Gemini에 붙여넣기(+이미지 첨부) → ③ 답변 붙여넣기 → 검증
 */
export function GeminiWeb({ text, urls, onPlan }: Props) {
  const [attach, setAttach] = useState(false);
  const [req, setReq] = useState<{ requestId: string; prompt: string; warnings: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fixPrompt, setFixPrompt] = useState<string | null>(null);

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(null), 2500);
      return true;
    } catch {
      setError("자동 복사가 막혀 있습니다. 아래 ‘직접 복사’ 상자를 열어 전체 선택 후 복사하세요.");
      return false;
    }
  };

  const makePrompt = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/manual/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, urls, hasAttachments: attach }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? `HTTP ${res.status}`);
      setReq(d);
      setAnswer("");
      setFixPrompt(null);
      await copy(d.prompt, "prompt");
    } catch (e) {
      setError((e as Error).message === "Failed to fetch" ? "서버에 연결할 수 없습니다." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!req) return;
    setError(null);
    setFixPrompt(null);
    setBusy(true);
    try {
      const res = await fetch("/api/manual/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: req.requestId, text: answer, warnings: req.warnings }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error ?? `HTTP ${res.status}`);
        setFixPrompt(d.fixPrompt ?? null);
        return;
      }
      onPlan(d.plan);
    } catch {
      setError("서버에 연결할 수 없습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack">
      <label className="row small" style={{ gap: 8 }}>
        <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
        일정표 캡처·PDF는 Gemini 창에 직접 첨부할게요
      </label>

      <div className="stack">
        <b>① 프롬프트 복사</b>
        <div className="row">
          <button className="btn" onClick={makePrompt} disabled={busy}>
            {busy && !req ? <><span className="spinner" /> 준비 중…</> : copied === "prompt" ? "복사됨 ✓" : req ? "프롬프트 다시 만들기" : "프롬프트 복사"}
          </button>
          <a className="btn secondary" href={GEMINI_URL} target="_blank" rel="noopener noreferrer">Gemini 열기 ↗</a>
        </div>
        {req && (
          <>
            <div className="small muted">
              요청 ID <b>{req.requestId}</b> · 프롬프트가 클립보드에 복사됐어요.
              {req.warnings.length > 0 && <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{req.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            </div>
            <details>
              <summary className="small">직접 복사 (자동 복사가 안 될 때)</summary>
              <textarea className="textarea" readOnly value={req.prompt} style={{ minHeight: 120, fontSize: 12, marginTop: 6 }}
                onFocus={(e) => e.target.select()} />
              <button className="btn secondary small" style={{ marginTop: 6 }} onClick={() => copy(req.prompt, "prompt")}>다시 복사</button>
            </details>
          </>
        )}
      </div>

      <div className="stack">
        <b>② Gemini에 붙여넣기</b>
        <p className="small muted" style={{ margin: 0 }}>
          Gemini 새 대화에 붙여넣고{attach ? " 캡처·PDF를 함께 첨부해" : ""} 보내세요. 답변이 끝나면 답변 아래 복사 버튼으로 전체를 복사하세요.
        </p>
      </div>

      <div className="stack">
        <b>③ Gemini 답변 붙여넣기</b>
        <textarea className="textarea" value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={!req}
          placeholder={req ? "```json 으로 시작하는 Gemini 답변 전체를 붙여넣으세요" : "먼저 ①에서 프롬프트를 복사하세요"} />
        <div>
          <button className="btn" onClick={apply} disabled={!req || !answer.trim() || busy}>
            {busy && req ? <><span className="spinner" /> 확인 중…</> : "결과 적용"}
          </button>
        </div>
      </div>

      {error && <div className="alert error" style={{ whiteSpace: "pre-wrap" }}>{error}</div>}
      {fixPrompt && (
        <div className="alert warn">
          같은 Gemini 대화에 아래 수정 요청을 보내고, 새 답변을 다시 붙여넣어 주세요.
          <div style={{ marginTop: 6 }}>
            <button className="btn small secondary" onClick={() => copy(fixPrompt, "fix")}>{copied === "fix" ? "복사됨 ✓" : "수정 요청 복사"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
