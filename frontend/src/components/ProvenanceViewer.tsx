import React, { useMemo } from "react";
import { AlertCircle, Eye } from "lucide-react";
import type { ExtractedIntelResponse } from "../types";

export interface ProvenanceViewerProps {
  transcript: string;
  extractedIntel: ExtractedIntelResponse;
}

type ProvenanceCategory = "hazard" | "rumor" | "retraction" | "target";

interface RawMatchSpan {
  start: number;
  end: number;
  category: ProvenanceCategory;
  label: string;
}

interface TranscriptSegment {
  text: string;
  category: ProvenanceCategory | null;
  labels: string[];
}

const CATEGORY_PRIORITY: Record<ProvenanceCategory, number> = {
  hazard: 4,
  rumor: 3,
  retraction: 2,
  target: 1,
};

const CATEGORY_STYLES: Record<ProvenanceCategory, string> = {
  hazard:
    "rounded-sm border border-red-500/45 bg-red-500/20 px-1 py-0.5 text-red-100",
  rumor:
    "rounded-sm border border-amber-500/45 bg-amber-500/20 px-1 py-0.5 text-amber-100",
  retraction:
    "rounded-sm border border-slate-600/55 bg-slate-800/75 px-1 py-0.5 text-slate-400 line-through decoration-slate-400",
  target:
    "rounded-sm border border-cyan-500/45 bg-cyan-500/20 px-1 py-0.5 text-cyan-100",
};

function findQuoteRanges(
  transcript: string,
  quote: string,
): Array<{ start: number; end: number }> {
  const trimmed = quote.trim();
  if (!trimmed || !transcript) {
    return [];
  }

  const ranges: Array<{ start: number; end: number }> = [];
  let searchFrom = 0;

  // Prefer exact verbatim matches first (supports duplicate occurrences).
  while (searchFrom < transcript.length) {
    const idx = transcript.indexOf(trimmed, searchFrom);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + trimmed.length });
    searchFrom = idx + trimmed.length;
  }

  if (ranges.length > 0) {
    return ranges;
  }

  // Case-insensitive fallback if casing drifted slightly.
  const lowerTranscript = transcript.toLowerCase();
  const lowerQuote = trimmed.toLowerCase();
  searchFrom = 0;

  while (searchFrom < lowerTranscript.length) {
    const idx = lowerTranscript.indexOf(lowerQuote, searchFrom);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + trimmed.length });
    searchFrom = idx + trimmed.length;
  }

  return ranges;
}

function buildSegmentedProvenance(
  transcript: string,
  intel: ExtractedIntelResponse,
): {
  segments: TranscriptSegment[];
  unmatchedQuotes: Array<{ category: ProvenanceCategory; quote: string }>;
} {
  if (!transcript) {
    return { segments: [], unmatchedQuotes: [] };
  }

  const candidates: Array<{
    quote: string;
    category: ProvenanceCategory;
    label: string;
  }> = [];

  for (const h of intel.confirmed_hazards) {
    if (h.evidence_quote && h.evidence_quote.trim()) {
      candidates.push({
        quote: h.evidence_quote,
        category: "hazard",
        label: `Confirmed Hazard (${h.location}: ${h.hazard})`,
      });
    }
  }

  for (const r of intel.unconfirmed_rumors) {
    if (r.evidence_quote && r.evidence_quote.trim()) {
      candidates.push({
        quote: r.evidence_quote,
        category: "rumor",
        label: `Unconfirmed Rumor (${r.location ?? "Unspecified"})`,
      });
    }
  }

  for (const ret of intel.retracted_false_alarms) {
    if (ret.evidence_quote && ret.evidence_quote.trim()) {
      candidates.push({
        quote: ret.evidence_quote,
        category: "retraction",
        label: `Retracted False Alarm (${ret.location ?? "Cleared"})`,
      });
    }
  }

  if (intel.target_evidence_quote && intel.target_evidence_quote.trim()) {
    candidates.push({
      quote: intel.target_evidence_quote,
      category: "target",
      label: `Target / Asset (${intel.target ?? "Destination"})`,
    });
  }

  const spans: RawMatchSpan[] = [];
  const unmatchedQuotes: Array<{ category: ProvenanceCategory; quote: string }> =
    [];

  for (const item of candidates) {
    const matched = findQuoteRanges(transcript, item.quote);
    if (matched.length === 0) {
      unmatchedQuotes.push({ category: item.category, quote: item.quote });
      continue;
    }
    for (const range of matched) {
      spans.push({
        start: range.start,
        end: range.end,
        category: item.category,
        label: item.label,
      });
    }
  }

  if (spans.length === 0) {
    return {
      segments: [{ text: transcript, category: null, labels: [] }],
      unmatchedQuotes,
    };
  }

  // Sweep-line partitioning handles exact duplicates and partial overlaps safely.
  const boundaries = new Set<number>([0, transcript.length]);
  for (const span of spans) {
    boundaries.add(span.start);
    boundaries.add(span.end);
  }
  const sortedBounds = Array.from(boundaries).sort((a, b) => a - b);

  const rawSegments: TranscriptSegment[] = [];
  for (let i = 0; i < sortedBounds.length - 1; i++) {
    const segStart = sortedBounds[i];
    const segEnd = sortedBounds[i + 1];
    if (segStart >= segEnd) continue;

    const covering = spans.filter(
      (s) => s.start <= segStart && s.end >= segEnd,
    );

    if (covering.length === 0) {
      rawSegments.push({
        text: transcript.slice(segStart, segEnd),
        category: null,
        labels: [],
      });
      continue;
    }

    let primaryCategory = covering[0].category;
    for (const s of covering) {
      if (CATEGORY_PRIORITY[s.category] > CATEGORY_PRIORITY[primaryCategory]) {
        primaryCategory = s.category;
      }
    }

    const uniqueLabels = Array.from(new Set(covering.map((s) => s.label)));
    rawSegments.push({
      text: transcript.slice(segStart, segEnd),
      category: primaryCategory,
      labels: uniqueLabels,
    });
  }

  // Coalesce adjacent identical segments cleanly.
  const merged: TranscriptSegment[] = [];
  for (const seg of rawSegments) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.category === seg.category &&
      prev.labels.join("|") === seg.labels.join("|")
    ) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }

  return { segments: merged, unmatchedQuotes };
}

export const ProvenanceViewer: React.FC<ProvenanceViewerProps> = ({
  transcript,
  extractedIntel,
}) => {
  const { segments, unmatchedQuotes } = useMemo(
    () => buildSegmentedProvenance(transcript, extractedIntel),
    [transcript, extractedIntel],
  );

  return (
    <section
      aria-label="Verbatim Source Provenance"
      className="rounded-md border border-[#1B263B] bg-[#0B111C]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B263B] bg-[#0D1523] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-cyan-400" />
          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-100">
              Source Provenance Highlighter
            </h3>
            <p className="font-mono text-[10px] text-slate-400">
              Verbatim <code className="text-slate-300">evidence_quote</code>{" "}
              spans · {extractedIntel.incident_id}
            </p>
          </div>
        </div>
      </div>

      {/* Compact Inline Legend */}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b border-[#182336] bg-[#080D16] px-4 py-2 font-mono text-[10px] text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border border-red-500/60 bg-red-500/30" />
          <span>Confirmed Hazard</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border border-amber-500/60 bg-amber-500/30" />
          <span>Unconfirmed Rumor</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-sm border border-slate-600/60 bg-slate-800 px-1 text-[9px] text-slate-400 line-through">
            abc
          </span>
          <span>Retracted False Alarm</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border border-cyan-500/60 bg-cyan-500/30" />
          <span>Target / Asset</span>
        </span>
      </div>

      {/* Verbatim Transcript Body (Safe React Nodes Only) */}
      <div className="space-y-2.5 p-4">
        <div className="rounded border border-[#19263C] bg-[#060B13] p-3 font-mono text-xs leading-relaxed text-slate-200">
          {segments.length === 0 ? (
            <span className="text-slate-500">No transcript text available.</span>
          ) : (
            segments.map((segment, index) => {
              if (!segment.category) {
                return <React.Fragment key={index}>{segment.text}</React.Fragment>;
              }

              if (segment.category === "retraction") {
                return (
                  <span
                    key={index}
                    title={segment.labels.join(" · ")}
                    className={CATEGORY_STYLES.retraction}
                  >
                    {segment.text}
                  </span>
                );
              }

              return (
                <mark
                  key={index}
                  title={segment.labels.join(" · ")}
                  className={CATEGORY_STYLES[segment.category]}
                >
                  {segment.text}
                </mark>
              );
            })
          )}
        </div>

        {unmatchedQuotes.length > 0 && (
          <div className="flex items-start gap-2 rounded border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-[11px] text-amber-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <div>
              <span className="font-semibold">
                {unmatchedQuotes.length} quote
                {unmatchedQuotes.length === 1 ? "" : "s"} had minor drift and{" "}
                {unmatchedQuotes.length === 1 ? "is" : "are"} shown in the review
                cards below:
              </span>{" "}
              <span className="font-mono text-[10px] text-amber-300/90">
                {unmatchedQuotes.map((u) => `"${u.quote}"`).join(" · ")}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
