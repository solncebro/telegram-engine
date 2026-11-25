type MarkdownV2MarkupKind =
  | "bold"
  | "italic"
  | "underline"
  | "strikethrough"
  | "spoiler"
  | "code"
  | "pre"
  | "link"
  | "blockquote";

type MarkdownV2RepairReason =
  | "unescaped_reserved"
  | "unpaired_marker"
  | "misnested_marker"
  | "disallowed_markup"
  | "dangling_backslash";

interface MarkdownV2RepairItem {
  /** Position of the escaped character in the input text. */
  index: number;
  character: string;
  reason: MarkdownV2RepairReason;
}

interface RepairMarkdownV2Options {
  /** Markup kinds kept as markup; every other kind is escaped. Default: all kinds. */
  allowedMarkupList?: MarkdownV2MarkupKind[];
}

interface RepairMarkdownV2Result {
  text: string;
  repairList: MarkdownV2RepairItem[];
}

/** One parsed piece: how it is written in MarkdownV2 and how it reads as plain text. */
interface MarkdownV2Piece {
  markup: string;
  plain: string;
}

interface MarkdownV2OpenEntity {
  kind: MarkdownV2MarkupKind;
  token: string;
  inputIndex: number;
  pieceIndex: number;
}

interface MarkdownV2MarkerToken {
  token: string;
  kind: MarkdownV2MarkupKind;
}

interface MarkdownV2ParseState {
  text: string;
  pieceList: MarkdownV2Piece[];
  repairList: MarkdownV2RepairItem[];
}

interface ParseMarkdownV2SegmentArgs {
  state: MarkdownV2ParseState;
  start: number;
  end: number;
  allowedKindSet: ReadonlySet<MarkdownV2MarkupKind>;
  isLinkText: boolean;
}

interface CopyMarkdownV2ContentArgs {
  state: MarkdownV2ParseState;
  start: number;
  end: number;
  isPlainVisible: boolean;
  shouldEscapeBacktick: boolean;
}

export type {
  MarkdownV2MarkupKind,
  MarkdownV2RepairReason,
  MarkdownV2RepairItem,
  RepairMarkdownV2Options,
  RepairMarkdownV2Result,
  MarkdownV2Piece,
  MarkdownV2OpenEntity,
  MarkdownV2MarkerToken,
  MarkdownV2ParseState,
  ParseMarkdownV2SegmentArgs,
  CopyMarkdownV2ContentArgs,
};
