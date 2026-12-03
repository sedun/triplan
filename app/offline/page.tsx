import Link from "next/link";

export default function Offline() {
  return (
    <main className="container" style={{ padding: "60px 16px", textAlign: "center" }}>
      <h1 className="h2">오프라인 상태예요</h1>
      <p className="muted">이 페이지는 아직 이 기기에 저장되지 않았습니다. 인터넷에 연결된 상태에서 한 번 열어두면 오프라인에서도 볼 수 있어요.</p>
      <Link href="/" className="btn">저장된 여행 보기</Link>
    </main>
  );
}
