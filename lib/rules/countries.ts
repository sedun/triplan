/**
 * 국가별 기본 정보 (AI 없이 쓰는 규칙 기반 데이터).
 * 전압·플러그는 잘 바뀌지 않는 정보만 넣었다. 입국 요건은 바뀔 수 있으므로
 * 항상 공식 사이트 링크와 함께 "출발 전 확인"으로 표시한다.
 */
export type CountryInfo = {
  name: string;
  voltage: number;
  plugs: string[];
  /** 한국 여권 기준 사전 전자여행허가 등 (확실히 알려진 것만) */
  entry?: { label: string; url: string };
  tips?: string[];
};

export const COUNTRIES: Record<string, CountryInfo> = {
  KR: { name: "대한민국", voltage: 220, plugs: ["C", "F"] },
  JP: { name: "일본", voltage: 100, plugs: ["A", "B"], entry: { label: "Visit Japan Web (입국·세관 사전 등록, 권장)", url: "https://www.vjw.digital.go.jp/" }, tips: ["동일본 50Hz / 서일본 60Hz"] },
  CN: { name: "중국", voltage: 220, plugs: ["A", "C", "I"] },
  HK: { name: "홍콩", voltage: 220, plugs: ["G"] },
  MO: { name: "마카오", voltage: 220, plugs: ["G"] },
  TW: { name: "대만", voltage: 110, plugs: ["A", "B"] },
  TH: { name: "태국", voltage: 220, plugs: ["A", "B", "C", "O"] },
  VN: { name: "베트남", voltage: 220, plugs: ["A", "C"] },
  PH: { name: "필리핀", voltage: 220, plugs: ["A", "B", "C"] },
  SG: { name: "싱가포르", voltage: 230, plugs: ["G"] },
  MY: { name: "말레이시아", voltage: 240, plugs: ["G"] },
  ID: { name: "인도네시아", voltage: 230, plugs: ["C", "F"] },
  KH: { name: "캄보디아", voltage: 230, plugs: ["A", "C", "G"] },
  US: { name: "미국", voltage: 120, plugs: ["A", "B"], entry: { label: "ESTA (전자여행허가)", url: "https://esta.cbp.dhs.gov/" } },
  CA: { name: "캐나다", voltage: 120, plugs: ["A", "B"], entry: { label: "eTA (전자여행허가)", url: "https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/eta.html" } },
  MX: { name: "멕시코", voltage: 127, plugs: ["A", "B"] },
  GU: { name: "괌", voltage: 110, plugs: ["A", "B"] },
  MP: { name: "사이판(북마리아나)", voltage: 120, plugs: ["A", "B"] },
  AU: { name: "호주", voltage: 230, plugs: ["I"], entry: { label: "ETA (전자여행허가)", url: "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/electronic-travel-authority-601" } },
  NZ: { name: "뉴질랜드", voltage: 230, plugs: ["I"], entry: { label: "NZeTA (전자여행허가)", url: "https://www.immigration.govt.nz/new-zealand-visas/visas/visa/nzeta" } },
  GB: { name: "영국", voltage: 230, plugs: ["G"], entry: { label: "UK ETA (전자여행허가)", url: "https://www.gov.uk/guidance/apply-for-an-electronic-travel-authorisation-eta" } },
  IE: { name: "아일랜드", voltage: 230, plugs: ["G"] },
  FR: { name: "프랑스", voltage: 230, plugs: ["C", "E"] },
  DE: { name: "독일", voltage: 230, plugs: ["C", "F"] },
  IT: { name: "이탈리아", voltage: 230, plugs: ["C", "F", "L"] },
  ES: { name: "스페인", voltage: 230, plugs: ["C", "F"] },
  PT: { name: "포르투갈", voltage: 230, plugs: ["C", "F"] },
  NL: { name: "네덜란드", voltage: 230, plugs: ["C", "F"] },
  BE: { name: "벨기에", voltage: 230, plugs: ["C", "E"] },
  CH: { name: "스위스", voltage: 230, plugs: ["C", "J"] },
  AT: { name: "오스트리아", voltage: 230, plugs: ["C", "F"] },
  CZ: { name: "체코", voltage: 230, plugs: ["C", "E"] },
  HU: { name: "헝가리", voltage: 230, plugs: ["C", "F"] },
  GR: { name: "그리스", voltage: 230, plugs: ["C", "F"] },
  HR: { name: "크로아티아", voltage: 230, plugs: ["C", "F"] },
  TR: { name: "튀르키예", voltage: 230, plugs: ["C", "F"] },
  AE: { name: "아랍에미리트", voltage: 230, plugs: ["G"] },
  FJ: { name: "피지", voltage: 240, plugs: ["I"] },
};

/** 한국 플러그(C/F)가 그대로 맞는지 */
export const needsAdapter = (c: CountryInfo) => !c.plugs.some((p) => ["C", "E", "F"].includes(p));

export const SAFETY_URL = "https://www.0404.go.kr/";
