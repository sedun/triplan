import type { PlaceInfo } from "./types";

/**
 * Google Maps Platform (Places API (New) + Routes API).
 * GOOGLE_MAPS_API_KEY 가 있을 때만 쓰인다. 실패하면 null 을 돌려주고 호출부는 'AI 추정'으로 표시한다.
 */
export const mapsConfigured = () => Boolean(process.env.GOOGLE_MAPS_API_KEY);

type Period = { open: { day: number; hour: number; minute: number }; close?: { day: number; hour: number; minute: number } };

export type FoundPlace = PlaceInfo & {
  businessStatus: string | null;
  periods: Period[] | null;
};

async function post<T>(url: string, fieldMask: string, body: unknown): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY!,
        "X-Goog-FieldMask": fieldMask,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("[maps]", url, res.status, (await res.text()).slice(0, 300));
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.error("[maps]", url, err);
    return null;
  }
}

const placeCache = new Map<string, Promise<FoundPlace | null>>();

/** 장소 이름(+도시)으로 실제 장소를 찾는다. 못 찾으면 null */
export function findPlace(query: string, near?: { lat: number; lng: number } | null): Promise<FoundPlace | null> {
  const key = `${query}|${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ""}`;
  if (!placeCache.has(key)) {
    placeCache.set(
      key,
      (async () => {
        type R = {
          places?: {
            id: string;
            displayName?: { text: string };
            formattedAddress?: string;
            location?: { latitude: number; longitude: number };
            googleMapsUri?: string;
            businessStatus?: string;
            regularOpeningHours?: { periods?: Period[] };
          }[];
        };
        const r = await post<R>(
          "https://places.googleapis.com/v1/places:searchText",
          "places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri,places.businessStatus,places.regularOpeningHours.periods",
          {
            textQuery: query,
            languageCode: "ko",
            pageSize: 1,
            ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 50000 } } } : {}),
          },
        );
        const p = r?.places?.[0];
        if (!p?.location) return null;
        return {
          placeId: p.id,
          name: p.displayName?.text ?? query,
          address: p.formattedAddress ?? null,
          lat: p.location.latitude,
          lng: p.location.longitude,
          mapsUrl: p.googleMapsUri ?? null,
          hoursToday: null,
          businessStatus: p.businessStatus ?? null,
          periods: p.regularOpeningHours?.periods ?? null,
        };
      })(),
    );
  }
  return placeCache.get(key)!;
}

const pad = (n: number) => String(n).padStart(2, "0");
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * 그 날짜의 영업시간과, [start, start+duration] 동안 열려 있는지.
 * 영업시간 정보가 없으면 open = null (판단 안 함).
 */
export function openingCheck(
  periods: Period[] | null,
  date: string,
  start: string | null,
  durationMin: number | null,
): { hoursToday: string | null; open: boolean | null } {
  if (!periods?.length) return { hoursToday: null, open: null };
  // 24시간 영업: close 없는 period 하나 (day 0, 00:00)
  if (periods.length === 1 && !periods[0].close) return { hoursToday: "24시간", open: true };
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  const todays = periods.filter((p) => p.open.day === day);
  if (!todays.length) return { hoursToday: "휴무", open: start ? false : null };
  const ranges = todays.map((p) => {
    const o = p.open.hour * 60 + p.open.minute;
    let c = p.close ? p.close.hour * 60 + p.close.minute : 24 * 60;
    if (p.close && p.close.day !== p.open.day) c += 24 * 60; // 자정 넘어 영업
    return [o, c] as const;
  });
  const hoursToday = ranges
    .map(([o, c]) => `${pad(Math.floor(o / 60))}:${pad(o % 60)}–${pad(Math.floor(c / 60) % 24)}:${pad(c % 60)}`)
    .join(", ");
  if (!start) return { hoursToday, open: null };
  const s = toMin(start);
  const e = s + Math.max(durationMin ?? 30, 15);
  return { hoursToday, open: ranges.some(([o, c]) => s >= o && e <= c + 15) };
}

const MODE = { transit: "TRANSIT", car: "DRIVE", taxi: "DRIVE", walk: "WALK" } as const;

/** 두 장소 사이 이동 시간(분). 대중교통 경로가 없으면 자동차로 다시 계산 */
export async function travelMinutes(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  transport: keyof typeof MODE,
): Promise<{ minutes: number; mode: string } | null> {
  const run = async (mode: string) => {
    type R = { routes?: { duration?: string; distanceMeters?: number }[] };
    const r = await post<R>("https://routes.googleapis.com/directions/v2:computeRoutes", "routes.duration,routes.distanceMeters", {
      origin: { location: { latLng: { latitude: a.lat, longitude: a.lng } } },
      destination: { location: { latLng: { latitude: b.lat, longitude: b.lng } } },
      travelMode: mode,
      languageCode: "ko",
    });
    const d = r?.routes?.[0]?.duration;
    return d ? Math.max(1, Math.round(parseInt(d, 10) / 60)) : null;
  };
  const mode = MODE[transport];
  // 1km 이내는 걸어서
  const km = haversineKm(a, b);
  if (km < 0.8) {
    const w = await run("WALK");
    if (w != null) return { minutes: w, mode: "도보" };
  }
  const m = await run(mode);
  if (m != null) return { minutes: m, mode: LABEL[mode] };
  if (mode === "TRANSIT") {
    const d = await run("DRIVE");
    if (d != null) return { minutes: d, mode: "차량(대중교통 경로 없음)" };
  }
  return null;
}

const LABEL: Record<string, string> = { TRANSIT: "대중교통", DRIVE: "차량", WALK: "도보" };

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
