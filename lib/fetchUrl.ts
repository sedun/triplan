import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type UrlReadResult =
  | { url: string; ok: true; title: string | null; text: string; contentType: "html" | "text" | "pdf"; pdfBase64?: string; embedded?: boolean; viaAI?: boolean }
  | { url: string; ok: false; reason: string; /** 서버는 못 읽었지만 AI 쪽 읽기 도구로 다시 시도할 만한 경우 */ retryWithAI?: boolean };

const MAX_BYTES = 4 * 1024 * 1024;
const MIN_TEXT_CHARS = 200;

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const mapped = v.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateIp(mapped[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

async function assertPublicHost(u: URL) {
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("http/https 주소만 읽을 수 있습니다.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal"))
    throw new Error("내부 주소는 읽을 수 없습니다.");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error("내부 주소는 읽을 수 없습니다.");
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITY[n.toLowerCase()] ?? m);
}

export function htmlToText(html: string): { title: string | null; text: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? null;
  const body = html
    .replace(/<(head|script|style|noscript|template|svg|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/table)[^>]*>/gi, "\n")
    .replace(/<(td|th)[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, " ");
  const text = decodeEntities(body)
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return { title: title ? decodeEntities(title) : null, text };
}


/**
 * 자바스크립트로 화면을 그리는 페이지도 HTML 안에 데이터(JSON-LD, Next.js/Nuxt 초기 상태 등)를
 * 담아 두는 경우가 많다. 그 안의 글자 값만 "경로: 값" 줄로 뽑아 본문 대신 쓴다.
 */
export function embeddedData(html: string): string {
  const blobs: string[] = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (let m; (m = re.exec(html)); ) {
    const attrs = m[1];
    const body = m[2].trim();
    if (!body) continue;
    if (/application\/(ld\+)?json/i.test(attrs) || /id=["']__NEXT_DATA__["']/i.test(attrs)) blobs.push(body);
    else {
      const st = body.match(/^(?:window\.)?(__NUXT__|__INITIAL_STATE__|__APOLLO_STATE__|__PRELOADED_STATE__)\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
      if (st) blobs.push(st[2]);
    }
  }
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (v: unknown, path: string, depth: number) => {
    if (lines.length > 3000 || depth > 14) return;
    if (typeof v === "string") {
      const t = v.replace(/\s+/g, " ").trim();
      if (t.length < 2 || t.length > 600 || /^(https?:|data:|\/)/.test(t) || /^[A-Za-z0-9+/=_-]{40,}$/.test(t)) return;
      const key = path.split(".").slice(-2).join(".");
      const line = `${key}: ${t}`;
      if (!seen.has(line)) { seen.add(line); lines.push(line); }
    } else if (typeof v === "number" || typeof v === "boolean") {
      const key = path.split(".").slice(-2).join(".");
      if (/date|time|day|flight|price|count|night/i.test(key)) lines.push(`${key}: ${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, depth + 1);
  };
  for (const b of blobs) {
    try { walk(JSON.parse(b), "", 0); } catch { /* JSON이 아닌 스크립트는 무시 */ }
  }
  const meta: string[] = [];
  for (const mm of html.matchAll(/<meta\s+[^>]*(?:name|property)=["'](description|og:title|og:description)["'][^>]*>/gi)) {
    const c = mm[0].match(/content=["']([^"']*)["']/i)?.[1];
    if (c) meta.push(`${mm[1]}: ${decodeEntities(c)}`);
  }
  return [...meta, ...lines].join("\n").slice(0, 80_000);
}

const JS_SHELL_PATTERNS = [
  /enable javascript/i,
  /javascript (is )?(required|disabled)/i,
  /자바스크립트(를)? (활성화|사용)/,
  /please turn on javascript/i,
  /checking your browser/i,
  /attention required.*cloudflare/i,
  /access denied/i,
  /captcha/i,
];

/**
 * 여행사 일정표 URL을 서버에서 직접 읽는다.
 * JS 렌더링 전용 페이지, 로그인/보안 차단 페이지 등 본문을 읽지 못하면 ok:false 를 돌려주고
 * 그 URL에 대해서는 AI에 아무것도 추측하게 하지 않는다.
 */
export async function readUrl(raw: string): Promise<UrlReadResult> {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { url: raw, ok: false, reason: "올바른 URL 형식이 아닙니다." };
  }
  try {
    let current = u;
    let res: Response | null = null;
    for (let hop = 0; hop < 5; hop++) {
      await assertPublicHost(current);
      res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; TriplanBot/1.0; itinerary reader)",
          Accept: "text/html,application/xhtml+xml,text/plain,application/pdf;q=0.9,*/*;q=0.5",
          "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
        },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        current = new URL(res.headers.get("location")!, current);
        continue;
      }
      break;
    }
    if (!res) throw new Error("응답 없음");
    if (res.status === 401 || res.status === 403)
      return { url: raw, ok: false, retryWithAI: res.status === 403, reason: `로그인 또는 보안 정책으로 접근이 차단되었습니다 (HTTP ${res.status}).` };
    if (res.status === 404) return { url: raw, ok: false, reason: "페이지를 찾을 수 없습니다 (HTTP 404)." };
    if (!res.ok) return { url: raw, ok: false, retryWithAI: res.status >= 429, reason: `페이지를 불러오지 못했습니다 (HTTP ${res.status}).` };

    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) return { url: raw, ok: false, reason: "페이지가 너무 큽니다." };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_BYTES) return { url: raw, ok: false, reason: "페이지가 너무 큽니다." };

    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("application/pdf")) {
      return { url: raw, ok: true, title: null, text: "", contentType: "pdf", pdfBase64: buf.toString("base64") };
    }
    const raw8 = buf.toString("utf8");
    if (ct.includes("text/plain")) {
      if (raw8.trim().length < MIN_TEXT_CHARS) return { url: raw, ok: false, reason: "본문 내용이 거의 없습니다." };
      return { url: raw, ok: true, title: null, text: raw8.slice(0, 120_000), contentType: "text" };
    }
    if (!ct.includes("html") && !ct.includes("xml")) {
      return { url: raw, ok: false, reason: `지원하지 않는 형식입니다 (${ct || "알 수 없음"}).` };
    }
    const { title, text } = htmlToText(raw8);
    const shell = text.length < 1500 && JS_SHELL_PATTERNS.some((p) => p.test(text));
    if (shell || text.length < MIN_TEXT_CHARS) {
      // 화면 글자는 없지만 페이지에 데이터가 들어 있으면 그것을 쓴다 (AI가 원문 데이터로 읽음)
      const data = embeddedData(raw8);
      if (data.length >= MIN_TEXT_CHARS * 2 && !/captcha|checking your browser|cloudflare/i.test(text))
        return { url: raw, ok: true, title, text: `[페이지 내장 데이터 — 화면 글자가 아닌 HTML 속 데이터에서 추출]\n${data}`, contentType: "html", embedded: true };
      return {
        url: raw,
        ok: false,
        retryWithAI: true,
        reason:
          "이 페이지는 자바스크립트로 화면을 그리거나 보안/로그인으로 보호되어 서버에서 본문을 읽을 수 없습니다. 일정표 화면을 스크린샷으로 올리거나 내용을 복사해 붙여넣어 주세요.",
      };
    }
    return { url: raw, ok: true, title, text: text.slice(0, 120_000), contentType: "html" };
  } catch (err) {
    const msg = (err as Error)?.name === "TimeoutError" ? "응답 시간이 초과되었습니다." : (err as Error).message;
    const internal = /내부 주소|http\/https/.test(msg);
    return { url: raw, ok: false, retryWithAI: !internal, reason: `페이지를 읽지 못했습니다: ${msg}` };
  }
}
