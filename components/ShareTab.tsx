"use client";

import { useEffect, useState } from "react";
import { getOwnerKey, type Snapshot } from "@/lib/client/store";

export function ShareTab({ data, owner, token }: { data: Snapshot; owner: boolean; token: string }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => setOrigin(location.origin), []);

  const shareUrl = `${origin}/t/${token}`;
  const editUrl = `${shareUrl}#key=${getOwnerKey(token) ?? ""}`;

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      prompt("아래 주소를 복사하세요", text);
    }
  };
  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title: data.plan.title, text: `${data.plan.title} 일정과 준비물 체크리스트`, url: shareUrl }).catch(() => {});
    } else {
      void copy(shareUrl, "share");
    }
  };

  return (
    <div className="stack" style={{ marginTop: 8 }}>
      <div className="card stack">
        <b>동승자에게 공유</b>
        <p className="small muted" style={{ margin: 0 }}>
          이 링크를 받은 사람은 일정·항공·메모를 보고, 준비물을 체크하거나 추가할 수 있어요. 체크 상태는 모두에게 몇 초 안에 반영됩니다.
          링크를 아는 사람은 누구나 볼 수 있으니 함께 가는 사람에게만 보내세요.
        </p>
        <input className="input" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
        <div className="row">
          <button className="btn" onClick={share}>공유하기</button>
          <button className="btn secondary" onClick={() => copy(shareUrl, "share")}>{copied === "share" ? "복사됨 ✓" : "링크 복사"}</button>
        </div>
      </div>

      <div className="card stack">
        <b>오프라인으로 보기</b>
        <p className="small muted" style={{ margin: 0 }}>
          인터넷이 될 때 이 페이지를 한 번 열어두면, 비행기 안이나 데이터가 없는 곳에서도 일정·메모·체크리스트를 볼 수 있고 체크도 됩니다.
          오프라인에서 한 체크는 다시 연결되면 자동으로 전송돼요. 홈 화면에 추가하면 앱처럼 열 수 있어요.
        </p>
        <p className="small" style={{ margin: 0 }}>마지막 동기화: {new Date(data.savedAt).toLocaleString("ko-KR")}</p>
      </div>

      {owner && (
        <div className="card stack">
          <b>내 다른 기기에서 편집하기</b>
          <p className="small muted" style={{ margin: 0 }}>
            편집 권한은 이 기기에 저장되어 있어요. 아래 편집 링크를 내 다른 기기에서 열면 그 기기에서도 일정·메모를 수정할 수 있습니다.
            <b> 편집 링크는 다른 사람에게 보내지 마세요.</b>
          </p>
          <div><button className="btn secondary small" onClick={() => copy(editUrl, "edit")}>{copied === "edit" ? "복사됨 ✓" : "편집 링크 복사"}</button></div>
        </div>
      )}
    </div>
  );
}
