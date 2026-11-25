import type { MarkdownV2MarkupKind, MarkdownV2RepairItem } from "./markdownV2Repair.types";

interface MarkdownV2RepairEvent {
  method: string;
  /** First line of the text as the app sent it, to tell which message was repaired. */
  firstLine: string;
  repairList: MarkdownV2RepairItem[];
}

interface MarkdownV2ParseFailureEvent {
  method: string;
  /** Repaired MarkdownV2 text Telegram still refused. */
  text: string;
  error: unknown;
}

interface MarkdownV2GuardOptions {
  allowedMarkupList?: MarkdownV2MarkupKind[];
  onRepair?: (event: MarkdownV2RepairEvent) => void;
  onParseFailure?: (event: MarkdownV2ParseFailureEvent) => void;
}

interface MarkdownV2GuardSettings {
  allowedMarkupList?: MarkdownV2MarkupKind[];
  onRepair: (event: MarkdownV2RepairEvent) => void;
  onParseFailure: (event: MarkdownV2ParseFailureEvent) => void;
}

interface GuardedPayload<TPayload> {
  payload: TPayload;
  /** Repaired MarkdownV2 text or caption, or null when the call carries none. */
  markdownText: string | null;
}

export type {
  MarkdownV2RepairEvent,
  MarkdownV2ParseFailureEvent,
  MarkdownV2GuardOptions,
  MarkdownV2GuardSettings,
  GuardedPayload,
};
