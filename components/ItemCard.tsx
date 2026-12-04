"use client";

import { useState } from "react";
import type { PublicPartner } from "@/lib/partners";
import type { ItineraryItem } from "@/lib/types";
import { Sources } from "./Sources";

const ICON: Record<string, string> = {
  sight: "🏛", activity: "🎡", food: "🍽", rest: "🛌", shopping: "🛍", transport: "🚆", lodging: "🏨", other: "📌",
};
const KIND_LABEL: Record<string, string> = {
  activity: "체험·액티비티", tour: "투어", ticket: "입장권", transfer: "교통·픽업", restaurant: "식당", lodging: "숙소",
};

export const mapSearch = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

export type LinkCtx = { token: string; city: string | null; country: string | null; date: string | null; partners: PublicPartner[] };

export function ItemCard({ it, ctx }: { it: ItineraryItem; ctx: LinkCtx | null }) {
  const ai = it.origin === "ai";
  const mapsHref = it.place?.mapsUrl ?? (it.location ? mapSearch(it.location) : null);
  return (
    <div className={`tl-item card ${ai ? "ai-item" : ""}`} style={{ marginTop: 8 }}>
      <div className="row" style={{ gap: 6 }}>
        {it.time && <span className="time">{it.time}</span>}
        <b>{it.category ? `${ICON[it.category] ?? ""} ` : ""}{it.title}</b>
        {ai ? <span className="badge">AI 제안</span> : it.origin === "input" && <span className="badge gray">확정</span>}
        {it.durationMin ? <span className="small muted">약 {it.durationMin >= 60 ? `${Math.floor(it.durationMin / 60)}시간${it.durationMin % 60 ? ` ${it.durationMin % 60}분` : ""}` : `${it.durationMin}분`}</span> : null}
      </div>
      {it.location && (
        <div className="small muted">
          📍 {mapsHref ? <a href={mapsHref} target="_blank" rel="noopener noreferrer">{it.place?.name ?? it.location}</a> : it.location}
          {it.place?.hoursToday && <> · 영업 {it.place.hoursToday}</>}
        </div>
      )}
      {it.description && <div className="small" style={{ marginTop: 4 }}>{it.description}</div>}
      {it.familyNote && <div className="small family-note">👶 {it.familyNote}</div>}
      {it.warnings?.map((w, i) => <div key={i} className="small warn-line">⚠️ {w}</div>)}
      {it.sources && it.sources.length > 0 && <div style={{ marginTop: 4 }}><Sources sources={it.sources} /></div>}
      {it.booking && ctx && <BookingLinks hint={it.booking} ctx={ctx} />}
    </div>
  );
}

export function TravelLeg({ t }: { t: NonNullable<ItineraryItem["travelToNext"]> }) {
  return (
    <div className="small muted travel-leg">
      ↓ {t.mode} 약 {t.minutes}분 <span className="muted">({t.basis === "google" ? "지도 기준" : "AI 추정"})</span>
    </div>
  );
}

function BookingLinks({ hint, ctx }: { hint: NonNullable<ItineraryItem["booking"]>; ctx: LinkCtx }) {
  const [open, setOpen] = useState(false);
  const list = ctx.partners.filter(
    (p) => p.kinds.includes(hint.kind) && (!p.countries || !ctx.country || p.countries.includes(ctx.country)),
  );
  if (!list.length) return null;
  const href = (pid: string) => {
    const q = new URLSearchParams({ p: pid, kind: hint.kind, q: hint.keywords, t: ctx.token });
    if (ctx.city) q.set("city", ctx.city);
    if (ctx.country) q.set("cc", ctx.country);
    if (ctx.date) q.set("date", ctx.date);
    return `/api/go?${q}`;
  };
  return (
    <div style={{ marginTop: 6 }}>
      <button className="btn ghost small" onClick={() => setOpen((x) => !x)}>
        🎟 {KIND_LABEL[hint.kind]} 예약 알아보기 {open ? "▲" : "▼"}
      </button>
      {open && (
        <div className="row small" style={{ gap: 10, marginTop: 4 }}>
          <span className="muted">“{hint.keywords}”</span>
          {list.map((p) => (
            <a key={p.id} href={href(p.id)} target="_blank" rel="noopener noreferrer sponsored">
              {p.name} ↗{p.sponsored && <span className="badge gray" style={{ marginLeft: 4 }}>제휴</span>}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
