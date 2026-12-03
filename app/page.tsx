import Link from "next/link";
import { MyTrips } from "@/components/MyTrips";

export default function Home() {
  return (
    <div data-theme="world">
      <header className="topbar">
        <div className="container">
          <Link href="/" className="logo">Tri<span>plan</span></Link>
        </div>
      </header>
      <section className="hero">
        <div className="container">
          <span className="motif">✈️</span>
          <h1>일정표만 넣으면<br />여행 준비가 끝나요</h1>
          <p style={{ margin: "0 0 18px", opacity: 0.95 }}>
            여행사 일정표·항공권 캡처·URL을 넣으면 항공편과 공항 정보, 추천 경로,
            동승자별 준비물 체크리스트를 만들어 링크 하나로 함께 봅니다.
          </p>
          <Link href="/new" className="btn" style={{ background: "#fff", color: "var(--accent)" }}>
            새 여행 만들기
          </Link>
        </div>
      </section>
      <main className="container" style={{ paddingTop: 20 }}>
        <div className="grid3" style={{ marginBottom: 20 }}>
          <div className="card"><b>1. 일정 입력</b><p className="small muted" style={{ margin: "4px 0 0" }}>텍스트·URL·스크린샷에서 항공편과 일정을 그대로 옮기고, 추천 경로와 공항 팁을 붙여요.</p></div>
          <div className="card"><b>2. 동승자·준비물</b><p className="small muted" style={{ margin: "4px 0 0" }}>여행지 전압·날씨·입국 요건과 연령대에 맞춘 준비물을 사람별로 만들어요.</p></div>
          <div className="card"><b>3. 메모·공유</b><p className="small muted" style={{ margin: "4px 0 0" }}>바우처·집합 시간 메모를 넣고 링크로 공유하면, 오프라인에서도 열람·체크돼요.</p></div>
        </div>
        <MyTrips />
      </main>
      <footer className="site">Triplan · AI가 만든 정보는 출발 전 예약처·공식 출처에서 한 번 더 확인하세요.</footer>
    </div>
  );
}
