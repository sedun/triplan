import type { Flight, FlightVerification } from "@/lib/types";

/**
 * 항공편 조회 API 연동부.
 * 현재 구현: AeroDataBox (RapidAPI). AERODATABOX_API_KEY 가 없으면 null 을 반환해
 * 호출 측이 웹 검색 대조로 넘어가게 한다. 다른 공급자(FlightAware AeroAPI 등)를
 * 붙일 때는 같은 시그니처의 함수를 추가하면 된다.
 */
export function flightApiConfigured(): boolean {
  return Boolean(process.env.AERODATABOX_API_KEY);
}

type AdbEndpoint = {
  airport?: { iata?: string; name?: string };
  scheduledTime?: { local?: string };
  terminal?: string;
};
type AdbFlight = { number?: string; airline?: { name?: string }; departure?: AdbEndpoint; arrival?: AdbEndpoint };

const hhmm = (s: string | null | undefined) => s?.match(/(\d{1,2}):(\d{2})/)?.slice(1, 3).map((p) => p.padStart(2, "0")).join(":") ?? null;
const ymd = (s: string | null | undefined) => s?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
const normTerm = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/TERMINAL|^T/g, "").trim() || null;

export async function verifyWithFlightApi(f: Flight): Promise<FlightVerification | null> {
  const key = process.env.AERODATABOX_API_KEY;
  if (!key) return null;
  const now = new Date().toISOString();
  const date = ymd(f.departure.localDateTime);
  if (!f.flightNumber || !date) {
    return {
      status: "unverified",
      method: "flight_api",
      details: ["편명 또는 출발 날짜가 확정되지 않아 운항 정보를 조회할 수 없습니다."],
      sources: [],
      checkedAt: now,
    };
  }
  const url = `https://aerodatabox.p.rapidapi.com/flights/number/${encodeURIComponent(f.flightNumber)}/${date}?withAircraftImage=false&withLocation=false`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "x-rapidapi-key": key, "x-rapidapi-host": "aerodatabox.p.rapidapi.com" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { status: "unverified", method: "flight_api", details: [`항공편 API 연결 실패: ${(e as Error).message}`], sources: [], checkedAt: now };
  }
  if (res.status === 204 || res.status === 404) {
    return { status: "not_found", method: "flight_api", details: [`${date} ${f.flightNumber} 운항 정보를 찾지 못했습니다. 편명/날짜를 확인하세요.`], sources: [], checkedAt: now };
  }
  if (!res.ok) {
    return { status: "unverified", method: "flight_api", details: [`항공편 API 오류 (HTTP ${res.status}).`], sources: [], checkedAt: now };
  }
  const list = (await res.json().catch(() => null)) as AdbFlight[] | null;
  if (!Array.isArray(list) || list.length === 0) {
    return { status: "not_found", method: "flight_api", details: [`${date} ${f.flightNumber} 운항 정보를 찾지 못했습니다.`], sources: [], checkedAt: now };
  }
  // 출발 공항이 일치하는 구간 우선 (경유편은 여러 구간이 나올 수 있음)
  const leg =
    list.find((l) => l.departure?.airport?.iata && l.departure.airport.iata === f.departure.airportIata) ?? list[0];

  const diffs: string[] = [];
  const cmp = (label: string, mine: string | null, theirs: string | null | undefined) => {
    if (!mine || !theirs) return;
    if (mine.toUpperCase() !== theirs.toUpperCase()) diffs.push(`${label}: 입력 '${mine}' ↔ 조회 '${theirs}'`);
  };
  cmp("출발 공항", f.departure.airportIata, leg.departure?.airport?.iata);
  cmp("도착 공항", f.arrival.airportIata, leg.arrival?.airport?.iata);
  cmp("출발 시각", hhmm(f.departure.localDateTime ?? f.departure.timeAsWritten), hhmm(leg.departure?.scheduledTime?.local));
  cmp("도착 시각", hhmm(f.arrival.localDateTime ?? f.arrival.timeAsWritten), hhmm(leg.arrival?.scheduledTime?.local));
  cmp("출발 터미널", normTerm(f.departure.terminal), normTerm(leg.departure?.terminal));
  cmp("도착 터미널", normTerm(f.arrival.terminal), normTerm(leg.arrival?.terminal));

  const info = [
    `조회 결과: ${leg.departure?.airport?.iata ?? "?"} ${hhmm(leg.departure?.scheduledTime?.local) ?? "?"}` +
      (leg.departure?.terminal ? ` (T${normTerm(leg.departure.terminal)})` : "") +
      ` → ${leg.arrival?.airport?.iata ?? "?"} ${hhmm(leg.arrival?.scheduledTime?.local) ?? "?"}` +
      (leg.arrival?.terminal ? ` (T${normTerm(leg.arrival.terminal)})` : ""),
  ];
  return {
    status: diffs.length ? "mismatch" : "match",
    method: "flight_api",
    details: diffs.length ? [...diffs, ...info, "입력값은 변경하지 않았습니다. 예약처에 확인 후 직접 수정하세요."] : info,
    sources: [{ title: "AeroDataBox 운항 스케줄", url: "https://aerodatabox.com" }],
    checkedAt: now,
  };
}
