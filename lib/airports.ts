/**
 * 공항 공식 사이트 (AI 없이 제공하는 공항 안내).
 * 터미널 배정·운영 시간은 바뀔 수 있어 내용을 직접 적지 않고 공식 안내로 연결한다.
 */
export const AIRPORTS: Record<string, { name: string; url: string }> = {
  ICN: { name: "인천국제공항", url: "https://www.airport.kr/" },
  GMP: { name: "김포국제공항", url: "https://www.airport.co.kr/gimpo/" },
  PUS: { name: "김해국제공항", url: "https://www.airport.co.kr/gimhae/" },
  CJU: { name: "제주국제공항", url: "https://www.airport.co.kr/jeju/" },
  TAE: { name: "대구국제공항", url: "https://www.airport.co.kr/daegu/" },
  CJJ: { name: "청주국제공항", url: "https://www.airport.co.kr/cheongju/" },
  KIX: { name: "간사이국제공항", url: "https://www.kansai-airport.or.jp/" },
  NRT: { name: "나리타국제공항", url: "https://www.narita-airport.jp/" },
  HND: { name: "하네다공항", url: "https://tokyo-haneda.com/" },
  FUK: { name: "후쿠오카공항", url: "https://www.fukuoka-airport.jp/" },
  CTS: { name: "신치토세공항", url: "https://www.new-chitose-airport.jp/" },
  OKA: { name: "나하공항", url: "https://www.naha-airport.co.jp/" },
  NGO: { name: "주부국제공항", url: "https://www.centrair.jp/" },
  TPE: { name: "타오위안국제공항", url: "https://www.taoyuan-airport.com/" },
  HKG: { name: "홍콩국제공항", url: "https://www.hongkongairport.com/" },
  SIN: { name: "싱가포르 창이공항", url: "https://www.changiairport.com/" },
  BKK: { name: "수완나품공항", url: "https://suvarnabhumi.airportthai.co.th/" },
  DAD: { name: "다낭국제공항", url: "https://danangairport.vn/" },
  CEB: { name: "막탄세부국제공항", url: "https://mactancebuairport.com/" },
  GUM: { name: "괌 국제공항", url: "https://www.guamairport.com/" },
  LAX: { name: "로스앤젤레스국제공항", url: "https://www.flylax.com/" },
  JFK: { name: "존 F. 케네디국제공항", url: "https://www.jfkairport.com/" },
  SFO: { name: "샌프란시스코국제공항", url: "https://www.flysfo.com/" },
  CDG: { name: "파리 샤를드골공항", url: "https://www.parisaeroport.fr/" },
  LHR: { name: "런던 히스로공항", url: "https://www.heathrow.com/" },
  FRA: { name: "프랑크푸르트공항", url: "https://www.frankfurt-airport.com/" },
  FCO: { name: "로마 피우미치노공항", url: "https://www.adr.it/" },
  SYD: { name: "시드니공항", url: "https://www.sydneyairport.com.au/" },
};

export const flightStatusUrl = (flightNumber: string) =>
  `https://www.flightaware.com/live/flight/${encodeURIComponent(flightNumber)}`;
