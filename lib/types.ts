import { z } from "zod";

/* ------------------------------------------------------------------ */
/* 저장되는 여행 계획 (trips.plan jsonb)                                */
/* ------------------------------------------------------------------ */

export const SourceRef = z.object({ title: z.string(), url: z.string() });
export type SourceRef = z.infer<typeof SourceRef>;

export const FlightEndpoint = z.object({
  airportIata: z.string().nullable(),
  airportName: z.string().nullable(),
  city: z.string().nullable(),
  terminal: z.string().nullable(),
  /** 현지 시각, 'YYYY-MM-DDTHH:mm' (입력에 연도/날짜가 없으면 null) */
  localDateTime: z.string().nullable(),
  /** 입력에 적힌 그대로의 시간 표기 (예: "10:25", "익일 06:10") */
  timeAsWritten: z.string().nullable(),
});
export type FlightEndpoint = z.infer<typeof FlightEndpoint>;

export const AirportGuide = z.object({
  airportIata: z.string(),
  airportName: z.string(),
  terminal: z.string().nullable(),
  terminalInfo: z.string().nullable(),
  tips: z.array(z.string()),
  sources: z.array(SourceRef),
});
export type AirportGuide = z.infer<typeof AirportGuide>;

export const FlightVerification = z.object({
  status: z.enum(["match", "mismatch", "not_found", "unverified"]),
  method: z.enum(["flight_api", "web_search", "none"]),
  details: z.array(z.string()),
  sources: z.array(SourceRef),
  checkedAt: z.string(),
});
export type FlightVerification = z.infer<typeof FlightVerification>;

export const Flight = z.object({
  id: z.string(),
  flightNumber: z.string().nullable(),
  airline: z.string().nullable(),
  departure: FlightEndpoint,
  arrival: FlightEndpoint,
  bookingRef: z.string().nullable(),
  sourceQuote: z.string().nullable(),
  verification: FlightVerification.nullable().optional(),
  departureGuide: AirportGuide.nullable().optional(),
  arrivalGuide: AirportGuide.nullable().optional(),
});
export type Flight = z.infer<typeof Flight>;

export const ItineraryItem = z.object({
  id: z.string(),
  time: z.string().nullable(),
  title: z.string(),
  location: z.string().nullable(),
  description: z.string().nullable(),
});
export type ItineraryItem = z.infer<typeof ItineraryItem>;

export const ItineraryDay = z.object({
  dayNumber: z.number().int(),
  date: z.string().nullable(),
  title: z.string().nullable(),
  items: z.array(ItineraryItem),
});
export type ItineraryDay = z.infer<typeof ItineraryDay>;

export const RouteStep = z.object({
  from: z.string(),
  to: z.string(),
  mode: z.string(),
  duration: z.string().nullable(),
  note: z.string().nullable(),
});
export const RouteDay = z.object({
  dayNumber: z.number().int(),
  summary: z.string(),
  steps: z.array(RouteStep),
  tips: z.array(z.string()),
});
export type RouteDay = z.infer<typeof RouteDay>;

export const Destination = z.object({
  countryCode: z.string(),
  countryName: z.string(),
  city: z.string().nullable(),
});

export const TripPlan = z.object({
  title: z.string(),
  summary: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  destinations: z.array(Destination),
  flights: z.array(Flight),
  days: z.array(ItineraryDay),
  route: z
    .object({
      days: z.array(RouteDay),
      sources: z.array(SourceRef),
      generatedAt: z.string(),
    })
    .nullable()
    .optional(),
  missingInfo: z.array(z.string()),
  inputWarnings: z.array(z.string()),
});
export type TripPlan = z.infer<typeof TripPlan>;

/* ------------------------------------------------------------------ */
/* 동승자 / 체크리스트 / 메모                                            */
/* ------------------------------------------------------------------ */

export const AGE_GROUPS = ["infant", "child", "teen", "adult", "senior"] as const;
export const AgeGroup = z.enum(AGE_GROUPS);
export type AgeGroup = z.infer<typeof AgeGroup>;
export const AGE_GROUP_LABEL: Record<AgeGroup, string> = {
  infant: "영유아 (0–3세)",
  child: "어린이 (4–12세)",
  teen: "청소년 (13–18세)",
  adult: "성인",
  senior: "시니어 (65세+)",
};

export const Traveler = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(40),
  ageGroup: AgeGroup,
  note: z.string().max(200).nullable(),
});
export type Traveler = z.infer<typeof Traveler>;

export type ChecklistItem = {
  id: string;
  travelerId: string | null;
  category: string;
  label: string;
  reason: string | null;
  priority: "essential" | "recommended";
  source: "ai" | "rule" | "user";
  checked: boolean;
  checkedAt: string | null;
};

export type Memo = {
  id: string;
  dayNumber: number;
  afterItemId: string | null;
  content: string;
  updatedAt: string;
};

export type DestinationFact = { label: string; value: string; sources: SourceRef[] };
export type ChecklistMeta = { facts: DestinationFact[]; generatedAt: string; notes: string[] };

export type JobStatus = "idle" | "running" | "done" | "error";

export type TripState = {
  shareToken: string;
  title: string;
  theme: string;
  plan: TripPlan;
  travelers: Traveler[];
  checklist: ChecklistItem[];
  checklistMeta: ChecklistMeta | null;
  aiProvider: "anthropic" | "gemini" | null;
  memos: Memo[];
  enrich: { status: JobStatus; error: string | null };
  checklistJob: { status: JobStatus; error: string | null };
  rev: number;
  updatedAt: string;
};
