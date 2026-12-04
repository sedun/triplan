import { z } from "zod";
import { BOOKING_KINDS, type BookingHint } from "@/lib/types";

/**
 * 예약 연계(여행사·액티비티·입장권·식당) 파트너.
 *
 * - 링크는 항상 서버 설정으로 만든다(/api/go). 클라이언트가 보낸 URL로 이동시키지 않는다(오픈 리다이렉트 방지).
 * - 기본 파트너는 Google 검색/지도뿐이다. 제휴사(여행사·액티비티 플랫폼)는 코드 수정 없이
 *   PARTNER_LINKS 환경변수(JSON)로 추가한다. 예:
 *   [{"id":"acme","name":"ACME 투어","kinds":["activity","tour","ticket"],"countries":["JP"],
 *     "url":"https://acme.example/search?q={query}&city={city}&date={date}&aff=MYID","sponsored":true}]
 * - 나중에 제휴 API(실시간 상품·가격)를 붙일 때는 PartnerProvider 에 offers() 를 구현해 추가한다.
 */

export type BookingKind = (typeof BOOKING_KINDS)[number];

export const PartnerConfig = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,30}$/),
  name: z.string().min(1).max(40),
  kinds: z.array(z.enum(BOOKING_KINDS)).min(1),
  /** ISO 국가 코드. 없으면 모든 나라 */
  countries: z.array(z.string().length(2)).optional(),
  /** {query} {city} {country} {date} 치환. https 만 허용 */
  url: z.string().startsWith("https://"),
  /** 제휴(광고) 링크 여부 — 화면에 '제휴' 표시 */
  sponsored: z.boolean().default(false),
});
export type PartnerConfig = z.infer<typeof PartnerConfig>;

const BUILT_IN: PartnerConfig[] = [
  { id: "google", name: "Google 검색", kinds: [...BOOKING_KINDS], url: "https://www.google.com/search?q={query}+{city}+예약", sponsored: false },
  { id: "gmaps", name: "Google 지도", kinds: ["restaurant", "lodging"], url: "https://www.google.com/maps/search/?api=1&query={query}+{city}", sponsored: false },
];

let cached: PartnerConfig[] | null = null;
export function partners(): PartnerConfig[] {
  if (cached) return cached;
  let extra: PartnerConfig[] = [];
  const raw = process.env.PARTNER_LINKS;
  if (raw) {
    try {
      extra = z.array(PartnerConfig).parse(JSON.parse(raw));
    } catch (err) {
      console.error("[partners] PARTNER_LINKS 형식 오류 — 무시합니다", err);
    }
  }
  // 제휴사를 먼저, 기본 검색은 뒤에
  cached = [...extra, ...BUILT_IN.filter((b) => !extra.some((e) => e.id === b.id))];
  return cached;
}

export type PublicPartner = Pick<PartnerConfig, "id" | "name" | "kinds" | "countries" | "sponsored">;
export const publicPartners = (): PublicPartner[] =>
  partners().map(({ id, name, kinds, countries, sponsored }) => ({ id, name, kinds, countries, sponsored }));

export type LinkCtx = { kind: BookingHint["kind"]; query: string; city: string | null; country: string | null; date: string | null };

export function partnersFor(kind: BookingKind, country: string | null): PartnerConfig[] {
  return partners().filter((p) => p.kinds.includes(kind) && (!p.countries || !country || p.countries.includes(country.toUpperCase())));
}

export function buildPartnerUrl(p: PartnerConfig, ctx: LinkCtx): string {
  const enc = (v: string | null) => encodeURIComponent(v ?? "");
  return p.url
    .replaceAll("{query}", enc(ctx.query))
    .replaceAll("{city}", enc(ctx.city))
    .replaceAll("{country}", enc(ctx.country))
    .replaceAll("{date}", enc(ctx.date))
    .replace(/(\+|%20)+$/g, "");
}
