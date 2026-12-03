import type { SourceRef } from "@/lib/types";

export function Sources({ sources }: { sources: SourceRef[] }) {
  if (!sources.length) return null;
  return (
    <span className="sources">
      출처:{" "}
      {sources.slice(0, 6).map((s, i) => (
        <span key={s.url}>
          {i > 0 && ", "}
          <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || new URL(s.url).hostname}</a>
        </span>
      ))}
    </span>
  );
}
