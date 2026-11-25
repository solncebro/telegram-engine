import type {
  CopyMarkdownV2ContentArgs,
  MarkdownV2MarkerToken,
  MarkdownV2MarkupKind,
  MarkdownV2OpenEntity,
  MarkdownV2ParseState,
  MarkdownV2Piece,
  MarkdownV2RepairReason,
  ParseMarkdownV2SegmentArgs,
  RepairMarkdownV2Options,
  RepairMarkdownV2Result,
} from "../types/markdownV2Repair.types";

const ALL_MARKUP_KIND_LIST: MarkdownV2MarkupKind[] = [
  "bold",
  "italic",
  "underline",
  "strikethrough",
  "spoiler",
  "code",
  "pre",
  "link",
  "blockquote",
];

// Link text may hold inline markup only: no nested link, no pre block, no quote.
const LINK_TEXT_FORBIDDEN_KIND_LIST: MarkdownV2MarkupKind[] = ["link", "pre", "blockquote"];

// Telegram reads "__" greedily before "_", so the longer token is tried first.
const MARKER_TOKEN_LIST: MarkdownV2MarkerToken[] = [
  { token: "__", kind: "underline" },
  { token: "||", kind: "spoiler" },
  { token: "*", kind: "bold" },
  { token: "_", kind: "italic" },
  { token: "~", kind: "strikethrough" },
];

const RESERVED_CHARACTER_SET = new Set(["_", "*", "[", "]", "(", ")", "~", "`", ">", "#", "+", "-", "=", "|", "{", "}", ".", "!"]);

const PRE_FENCE = "```";
const EXPANDABLE_QUOTE_START = "**>";
const EXPANDABLE_QUOTE_END = "||";
const CUSTOM_EMOJI_URL_PREFIX = "tg://emoji?id=";
const PRE_LANGUAGE_PATTERN = /^[^\s`\\]+$/;

const isEscapableCharacter = (character: string | undefined): boolean => {
  if (character === undefined || character.length === 0) {
    return false;
  }

  const code = character.charCodeAt(0);

  return code >= 1 && code <= 126;
};

const pushPiece = (state: MarkdownV2ParseState, markup: string, plain: string): void => {
  state.pieceList.push({ markup, plain });
};

const buildEscapedPiece = (token: string): MarkdownV2Piece => ({
  markup: token.split("").map((character) => `\\${character}`).join(""),
  plain: token,
});

const escapeToken = (state: MarkdownV2ParseState, index: number, token: string, reason: MarkdownV2RepairReason): void => {
  state.pieceList.push(buildEscapedPiece(token));
  token.split("").forEach((character, offset) => state.repairList.push({ index: index + offset, character, reason }));
};

/** First index in [from, end) that matches, stepping over escaped pairs the way Telegram does. */
const findUnescapedIndex = (text: string, from: number, end: number, isMatch: (index: number) => boolean): number => {
  let index = from;

  while (index < end) {
    if (text[index] === "\\" && index + 1 < end && isEscapableCharacter(text[index + 1])) {
      index += 2;

      continue;
    }

    if (isMatch(index)) {
      return index;
    }

    index++;
  }

  return -1;
};

/** Content of code, pre and link url is kept as written; only what Telegram would refuse there is escaped. */
const copyVerbatimContent = ({ state, start, end, isPlainVisible, shouldEscapeBacktick }: CopyMarkdownV2ContentArgs): void => {
  const { text } = state;
  let index = start;

  while (index < end) {
    const character = text[index];

    if (character === "\\") {
      if (index + 1 < end && isEscapableCharacter(text[index + 1])) {
        pushPiece(state, text.slice(index, index + 2), isPlainVisible ? text[index + 1] : "");
        index += 2;

        continue;
      }

      escapeToken(state, index, "\\", "dangling_backslash");
      index++;

      continue;
    }

    if (shouldEscapeBacktick && character === "`") {
      escapeToken(state, index, "`", "unescaped_reserved");
      index++;

      continue;
    }

    pushPiece(state, character, isPlainVisible ? character : "");
    index++;
  }
};

const handlePreBlock = (args: ParseMarkdownV2SegmentArgs, index: number): number => {
  const { state, end, allowedKindSet } = args;
  const { text } = state;
  const contentStart = index + PRE_FENCE.length;
  const closingIndex = allowedKindSet.has("pre")
    ? findUnescapedIndex(text, contentStart, end, (candidate) => candidate + PRE_FENCE.length <= end && text.startsWith(PRE_FENCE, candidate))
    : -1;

  if (closingIndex === -1) {
    // Telegram always reads three backticks as a pre fence, so only escaping the first one keeps the rest readable as written.
    escapeToken(state, index, "`", allowedKindSet.has("pre") ? "unpaired_marker" : "disallowed_markup");

    return index + 1;
  }

  pushPiece(state, PRE_FENCE, "");
  const newlineIndex = text.indexOf("\n", contentStart);
  const hasLanguage = newlineIndex > contentStart && newlineIndex < closingIndex && PRE_LANGUAGE_PATTERN.test(text.slice(contentStart, newlineIndex));
  const bodyStart = hasLanguage ? newlineIndex + 1 : contentStart;

  if (hasLanguage) {
    pushPiece(state, text.slice(contentStart, bodyStart), "");
  }

  copyVerbatimContent({ state, start: bodyStart, end: closingIndex, isPlainVisible: true, shouldEscapeBacktick: true });
  pushPiece(state, PRE_FENCE, "");

  return closingIndex + PRE_FENCE.length;
};

const handleBacktick = (args: ParseMarkdownV2SegmentArgs, index: number): number => {
  const { state, end, allowedKindSet } = args;
  const { text } = state;

  if (index + PRE_FENCE.length <= end && text.startsWith(PRE_FENCE, index)) {
    return handlePreBlock(args, index);
  }

  if (!allowedKindSet.has("code")) {
    escapeToken(state, index, "`", "disallowed_markup");

    return index + 1;
  }

  const closingIndex = findUnescapedIndex(text, index + 1, end, (candidate) => text[candidate] === "`");

  if (closingIndex === -1) {
    escapeToken(state, index, "`", "unpaired_marker");

    return index + 1;
  }

  pushPiece(state, "`", "");
  copyVerbatimContent({ state, start: index + 1, end: closingIndex, isPlainVisible: true, shouldEscapeBacktick: false });
  pushPiece(state, "`", "");

  return closingIndex + 1;
};

/** Index of the closing ")" when "[" at the index starts a complete "[text](url)", otherwise -1. */
const findLinkEnd = (text: string, index: number, end: number): number => {
  const bracketIndex = findUnescapedIndex(text, index + 1, end, (candidate) => text[candidate] === "]");

  if (bracketIndex === -1 || bracketIndex + 1 >= end || text[bracketIndex + 1] !== "(") {
    return -1;
  }

  return findUnescapedIndex(text, bracketIndex + 2, end, (candidate) => text[candidate] === ")");
};

const findLinkTextEnd = (text: string, index: number, end: number): number =>
  findUnescapedIndex(text, index + 1, end, (candidate) => text[candidate] === "]");

const isCustomEmojiStart = (args: ParseMarkdownV2SegmentArgs, index: number): boolean => {
  const { state, end, allowedKindSet } = args;
  const { text } = state;

  if (!allowedKindSet.has("link") || text[index + 1] !== "[" || findLinkEnd(text, index + 1, end) === -1) {
    return false;
  }

  // An emoji definition with any other url is refused by Telegram, so its "!" is escaped and the link stays a link.
  return text.startsWith(CUSTOM_EMOJI_URL_PREFIX, findLinkTextEnd(text, index + 1, end) + 2);
};

const handleOpeningBracket = (args: ParseMarkdownV2SegmentArgs, index: number): number => {
  const { state, end, allowedKindSet } = args;
  const { text } = state;

  if (!allowedKindSet.has("link")) {
    escapeToken(state, index, "[", "disallowed_markup");

    return index + 1;
  }

  const linkEnd = findLinkEnd(text, index, end);

  if (linkEnd === -1) {
    escapeToken(state, index, "[", "unescaped_reserved");

    return index + 1;
  }

  const textEnd = findLinkTextEnd(text, index, end);
  const linkTextKindSet = new Set([...allowedKindSet].filter((kind) => !LINK_TEXT_FORBIDDEN_KIND_LIST.includes(kind)));

  pushPiece(state, "[", "");
  parseSegment({ state, start: index + 1, end: textEnd, allowedKindSet: linkTextKindSet, isLinkText: true });
  pushPiece(state, "](", "");
  copyVerbatimContent({ state, start: textEnd + 2, end: linkEnd, isPlainVisible: false, shouldEscapeBacktick: false });
  pushPiece(state, ")", "");

  return linkEnd + 1;
};

const escapeUnpairedEntityList = (state: MarkdownV2ParseState, openEntityList: MarkdownV2OpenEntity[]): void => {
  for (const { token, inputIndex, pieceIndex } of openEntityList) {
    state.pieceList[pieceIndex] = buildEscapedPiece(token);
    token.split("").forEach((character, offset) =>
      state.repairList.push({ index: inputIndex + offset, character, reason: "unpaired_marker" }),
    );
  }
};

const parseSegment = (args: ParseMarkdownV2SegmentArgs): void => {
  const { state, start, end, allowedKindSet, isLinkText } = args;
  const { text } = state;
  const openEntityList: MarkdownV2OpenEntity[] = [];
  const isQuoteAllowed = allowedKindSet.has("blockquote");
  let isInsideExpandableQuote = false;
  let index = start;

  while (index < end) {
    const character = text[index];
    const isLineStart = !isLinkText && (index === 0 || text[index - 1] === "\n");

    if (isLineStart && !text.startsWith(">", index)) {
      isInsideExpandableQuote = false;
    }

    if (character === "\\") {
      if (index + 1 < end && isEscapableCharacter(text[index + 1])) {
        pushPiece(state, text.slice(index, index + 2), text[index + 1]);
        index += 2;

        continue;
      }

      escapeToken(state, index, "\\", "dangling_backslash");
      index++;

      continue;
    }

    if (character === "`") {
      index = handleBacktick(args, index);

      continue;
    }

    if (character === "[") {
      index = handleOpeningBracket(args, index);

      continue;
    }

    if (character === "!" && isCustomEmojiStart(args, index)) {
      pushPiece(state, "!", "");
      index++;

      continue;
    }

    // Telegram refuses a quote that starts while an inline entity from an earlier line is still open
    // (live: "*a\n>b*" -> "Can't find end of Bold entity"), so such a ">" is plain text.
    const canStartQuote = isLineStart && isQuoteAllowed && openEntityList.length === 0;

    if (canStartQuote && text.startsWith(EXPANDABLE_QUOTE_START, index)) {
      pushPiece(state, EXPANDABLE_QUOTE_START, "");
      isInsideExpandableQuote = true;
      index += EXPANDABLE_QUOTE_START.length;

      continue;
    }

    if (isLineStart && character === ">") {
      if (canStartQuote) {
        pushPiece(state, ">", "");
      } else {
        escapeToken(state, index, ">", isQuoteAllowed ? "unescaped_reserved" : "disallowed_markup");
        isInsideExpandableQuote = false;
      }

      index++;

      continue;
    }

    const topEntity = openEntityList[openEntityList.length - 1];
    const afterEndMarkIndex = index + EXPANDABLE_QUOTE_END.length;
    const isExpandableQuoteEnd =
      isInsideExpandableQuote &&
      topEntity?.kind !== "spoiler" &&
      text.startsWith(EXPANDABLE_QUOTE_END, index) &&
      (afterEndMarkIndex === end || text[afterEndMarkIndex] === "\n");

    if (isExpandableQuoteEnd) {
      pushPiece(state, EXPANDABLE_QUOTE_END, "");
      isInsideExpandableQuote = false;
      index = afterEndMarkIndex;

      continue;
    }

    const marker = MARKER_TOKEN_LIST.find(({ token }) => index + token.length <= end && text.startsWith(token, index));

    if (marker) {
      const { token, kind } = marker;

      if (!allowedKindSet.has(kind)) {
        escapeToken(state, index, token, "disallowed_markup");
      } else if (topEntity?.kind === kind) {
        openEntityList.pop();
        pushPiece(state, token, "");
      } else if (openEntityList.some((entity) => entity.kind === kind)) {
        escapeToken(state, index, token, "misnested_marker");
      } else {
        openEntityList.push({ kind, token, inputIndex: index, pieceIndex: state.pieceList.length });
        pushPiece(state, token, "");
      }

      index += token.length;

      continue;
    }

    if (RESERVED_CHARACTER_SET.has(character)) {
      escapeToken(state, index, character, "unescaped_reserved");
    } else {
      pushPiece(state, character, character);
    }

    index++;
  }

  escapeUnpairedEntityList(state, openEntityList);
};

const parseMarkdownV2 = (text: string, options: RepairMarkdownV2Options = {}): MarkdownV2ParseState => {
  const state: MarkdownV2ParseState = { text, pieceList: [], repairList: [] };
  const allowedKindSet = new Set(options.allowedMarkupList ?? ALL_MARKUP_KIND_LIST);

  parseSegment({ state, start: 0, end: text.length, allowedKindSet, isLinkText: false });
  state.repairList.sort((left, right) => left.index - right.index);

  return state;
};

/**
 * Escapes whatever Telegram would refuse in a MarkdownV2 text, without deleting anything.
 * Text Telegram accepts comes back unchanged, and a repaired text needs no second repair.
 */
const repairMarkdownV2 = (text: string, options?: RepairMarkdownV2Options): RepairMarkdownV2Result => {
  const { pieceList, repairList } = parseMarkdownV2(text, options);

  return { text: pieceList.map(({ markup }) => markup).join(""), repairList };
};

/** Plain reading of a MarkdownV2 text: markup removed, escapes resolved, a link reduced to its text. */
const stripMarkdownV2 = (text: string, options?: RepairMarkdownV2Options): string =>
  parseMarkdownV2(text, options).pieceList.map(({ plain }) => plain).join("");

export { repairMarkdownV2, stripMarkdownV2 };
