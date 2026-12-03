/**
 * 여행지 날씨 (Open-Meteo, API 키 불필요).
 * 출발이 16일 이내면 예보, 그보다 멀면 "작년 같은 기간 실제 관측값"을 참고치로 쓴다.
 */
export type WeatherSummary = {
  place: string;
  basis: "forecast" | "last_year";
  from: string;
  to: string;
  tMaxAvg: number;
  tMinAvg: number;
  precipTotal: number;
  rainyDays: number;
};

const day = 86400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function getWeather(place: string, start: string, end: string | null): Promise<WeatherSummary | null> {
  const s = new Date(start + "T00:00:00Z");
  if (isNaN(s.getTime())) return null;
  let e = end ? new Date(end + "T00:00:00Z") : new Date(s.getTime() + 3 * day);
  if (isNaN(e.getTime()) || e < s) e = new Date(s.getTime() + 3 * day);
  if (e.getTime() - s.getTime() > 13 * day) e = new Date(s.getTime() + 13 * day);

  const geo = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=ko&format=json`,
    { signal: AbortSignal.timeout(8000) },
  ).then((r) => (r.ok ? r.json() : null));
  const g = geo?.results?.[0];
  if (!g) return null;

  const daysAhead = (s.getTime() - Date.now()) / day;
  const forecast = daysAhead >= -1 && (e.getTime() - Date.now()) / day <= 15;
  const shift = (d: Date) => new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()));
  const [from, to] = forecast ? [iso(s), iso(e)] : [iso(shift(s)), iso(shift(e))];
  const base = forecast ? "https://api.open-meteo.com/v1/forecast" : "https://archive-api.open-meteo.com/v1/archive";
  const data = await fetch(
    `${base}?latitude=${g.latitude}&longitude=${g.longitude}&start_date=${from}&end_date=${to}` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`,
    { signal: AbortSignal.timeout(8000) },
  ).then((r) => (r.ok ? r.json() : null));
  const d = data?.daily;
  if (!d?.temperature_2m_max?.length) return null;
  const nums = (a: (number | null)[]) => a.filter((x): x is number => typeof x === "number");
  const avg = (a: number[]) => Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10;
  const tmax = nums(d.temperature_2m_max);
  const tmin = nums(d.temperature_2m_min);
  const pr = nums(d.precipitation_sum);
  if (!tmax.length || !tmin.length) return null;
  return {
    place: [g.name, g.country].filter(Boolean).join(", "),
    basis: forecast ? "forecast" : "last_year",
    from,
    to,
    tMaxAvg: avg(tmax),
    tMinAvg: avg(tmin),
    precipTotal: Math.round(pr.reduce((x, y) => x + y, 0) * 10) / 10,
    rainyDays: pr.filter((x) => x >= 1).length,
  };
}
