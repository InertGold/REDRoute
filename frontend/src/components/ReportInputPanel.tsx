import React from "react";
import {
  FileText,
  Loader2,
  PenLine,
  Radio,
  Sparkles,
  Trash2,
} from "lucide-react";
import { DEMO_PRESETS, type DemoPreset } from "../presets";
import type { WorkflowStage } from "../types";

export interface ReportInputPanelProps {
  transcript: string;
  selectedPresetId: string | null;
  workflowStage: WorkflowStage;
  isExtracting: boolean;
  onChangeTranscript: (value: string) => void;
  onSelectPreset: (preset: DemoPreset) => void;
  onProcessReport: () => void;
  onEnterManualMode: () => void;
  onClearTranscript: () => void;
}

const STAGE_BADGE: Record<
  WorkflowStage,
  { label: string; className: string }
> = {
  IDLE: {
    label: "STANDBY",
    className: "border-[#24344E] bg-[#0B1424] text-slate-300",
  },
  EXTRACTING: {
    label: "EXTRACTING",
    className: "border-blue-500/50 bg-blue-950/60 text-blue-200",
  },
  INVALID_INPUT: {
    label: "MORE INTEL REQ",
    className: "border-red-500/55 bg-red-950/60 text-red-200",
  },
  AWAITING_HITL: {
    label: "HITL REVIEW",
    className: "border-amber-500/55 bg-amber-950/55 text-amber-200",
  },
  MANUAL_FALLBACK: {
    label: "MANUAL MODE",
    className: "border-amber-500/55 bg-amber-950/55 text-amber-200",
  },
  ROUTED: {
    label: "ROUTED",
    className: "border-emerald-500/50 bg-emerald-950/50 text-emerald-200",
  },
};

export const ReportInputPanel: React.FC<ReportInputPanelProps> = ({
  transcript,
  selectedPresetId,
  workflowStage,
  isExtracting,
  onChangeTranscript,
  onSelectPreset,
  onProcessReport,
  onEnterManualMode,
  onClearTranscript,
}) => {
  const stageBadge = STAGE_BADGE[workflowStage];
  const canProcess = !isExtracting && transcript.trim().length > 0;

  return (
    <section
      aria-label="Field Report Ingestion"
      className="rounded-md border border-[#1B263B] bg-[#0B111C]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B263B] bg-[#0D1523] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Radio className="h-4 w-4 text-red-400" />
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-slate-100">
              Field Report Input
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              Unstructured Radio Intel → Agnes 3.0 Flash Extraction
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${stageBadge.className}`}
        >
          {isExtracting && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
          <span>{stageBadge.label}</span>
        </span>
      </div>

      <div className="space-y-3.5 p-4">
        {/* 4 Quick-Load Scenario Preset Chips */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              <FileText className="h-3.5 w-3.5 text-blue-400" />
              <span>Scenario Presets</span>
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              Loads transcript &amp; resets draft
            </span>
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {DEMO_PRESETS.map((preset) => {
              const isSelected =
                selectedPresetId === preset.id &&
                transcript.trim() === preset.transcript.trim();

              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isExtracting}
                  onClick={() => onSelectPreset(preset)}
                  title={preset.expectedOutcome}
                  className={`cursor-pointer rounded border px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                    isSelected
                      ? "border-blue-500/75 bg-blue-950/40 text-slate-50"
                      : "border-[#1D2B42] bg-[#070D17] text-slate-300 hover:border-[#31476B] hover:bg-[#0D1626]"
                  }`}
                >
                  <span className="block truncate text-xs font-semibold">
                    {preset.shortLabel}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-[10px] text-slate-400">
                    {preset.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Raw Field Transcript Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="field-transcript-input"
              className="text-xs font-medium text-slate-300"
            >
              Raw Field Transcript
            </label>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                {transcript.length} chars
              </span>
              {transcript.length > 0 && (
                <button
                  type="button"
                  disabled={isExtracting}
                  onClick={onClearTranscript}
                  className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-400 transition-colors hover:bg-[#162236] hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>

          <textarea
            id="field-transcript-input"
            rows={4}
            value={transcript}
            disabled={isExtracting}
            onChange={(event) => onChangeTranscript(event.target.value)}
            placeholder="Paste emergency radio transcript or select a preset above..."
            spellCheck={false}
            className="tactical-scroll w-full resize-y rounded border border-[#263650] bg-[#070D17] px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-65"
          />
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
          <button
            type="button"
            disabled={!canProcess}
            onClick={onProcessReport}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded border border-blue-500/60 bg-blue-600 px-4 py-2 text-xs font-semibold tracking-wide text-white transition-colors duration-150 hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:border-[#24344E] disabled:bg-[#131E30] disabled:text-slate-500"
          >
            {isExtracting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Extracting Intel...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Process Field Report</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isExtracting}
            onClick={onEnterManualMode}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2B3D5B] bg-[#0E1624] px-3 py-2 text-xs font-medium text-slate-200 transition-colors duration-150 hover:border-amber-400/55 hover:bg-[#162238] hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
            title="Bypass AI extraction and configure hazards manually for deterministic Dijkstra routing"
          >
            <PenLine className="h-3.5 w-3.5 text-amber-400" />
            <span>Manual Entry Mode</span>
          </button>
        </div>
      </div>
    </section>
  );
};
