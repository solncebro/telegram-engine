import { repairMarkdownV2, stripMarkdownV2 } from "../../src/message/markdownV2Repair";
import type { MarkdownV2MarkupKind } from "../../src/types/markdownV2Repair.types";
import { MARKDOWN_V2_CORPUS_CASE_LIST } from "./markdownV2Corpus";

const RUBBER_OPTIONS = { allowedMarkupList: ["bold", "italic", "code"] as MarkdownV2MarkupKind[] };
const RESERVED_CHARACTER_LIST = ["_", "*", "[", "]", "(", ")", "~", "`", ">", "#", "+", "-", "=", "|", "{", "}", ".", "!"];
const FUZZ_ALPHABET = [...RESERVED_CHARACTER_LIST, "\\", "a", "b", "Z", " ", "\n", "é"];
const FUZZ_CASE_COUNT = 4000;
const FUZZ_MAX_LENGTH = 24;

const createRandom = (seed: number): (() => number) => {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

const buildFuzzCorpus = (): string[] => {
  const random = createRandom(20261118);
  const corpus: string[] = [];

  for (let caseIndex = 0; caseIndex < FUZZ_CASE_COUNT; caseIndex++) {
    const length = Math.floor(random() * (FUZZ_MAX_LENGTH + 1));
    let text = "";

    for (let position = 0; position < length; position++) {
      text += FUZZ_ALPHABET[Math.floor(random() * FUZZ_ALPHABET.length)];
    }

    corpus.push(text);
  }

  return corpus;
};

const INCIDENT_CAPTION = "*Trade closed* `BLESSUSDT`\nPnL \\-1\\.77%";
const INCIDENT_RAW_LINE = "(other asset or fills outside read window)";

describe("repairMarkdownV2", () => {
  describe("text Telegram accepts is returned unchanged", () => {
    it.each([
      ["bold and code", "*Trade closed* `BLESSUSDT`"],
      ["pre-escaped text", "PnL \\-1\\.77% \\(net\\)"],
      ["italic time", "_12:00:01 UTC_"],
      ["code span with reserved characters", "`a (b). -c` done"],
      ["link", "[site](https://example.com/a_b?x=1)"],
      ["link with escaped paren in url", "[x](https://example.com/p(1\\))"],
      ["custom emoji", "![👍](tg://emoji?id=5368324170671202286)"],
      ["pre block", "```ts\nconst a = (1);\n```"],
      ["multi-line bold", "*first line\nsecond line*"],
      ["nested entities", "*bold _italic_ ~strike~ ||spoiler|| __under__*"],
      ["blockquote", ">quote\n>more\nnormal"],
      ["expandable blockquote", "**>first\n>last||"],
      ["escape of an ordinary character", "a\\b"],
      ["empty bold separator", "___italic underline_**__"],
    ])("%s", (_name, text) => {
      expect(repairMarkdownV2(text)).toEqual({ text, repairList: [] });
    });
  });

  it("escapes only the raw line added to a valid caption", () => {
    const input = `${INCIDENT_CAPTION}\n${INCIDENT_RAW_LINE}`;
    const result = repairMarkdownV2(input);
    const openIndex = INCIDENT_CAPTION.length + 1;

    expect(result.text).toBe(`${INCIDENT_CAPTION}\n\\(other asset or fills outside read window\\)`);
    expect(result.repairList).toEqual([
      { index: openIndex, character: "(", reason: "unescaped_reserved" },
      { index: openIndex + INCIDENT_RAW_LINE.length - 1, character: ")", reason: "unescaped_reserved" },
    ]);
    expect(input[result.repairList[0].index]).toBe("(");
    expect(input[result.repairList[1].index]).toBe(")");
  });

  it("escapes parens of a plain status line", () => {
    expect(repairMarkdownV2("Entry: not placed (busy or mode off)").text).toBe("Entry: not placed \\(busy or mode off\\)");
  });

  describe("each reserved character", () => {
    it.each(RESERVED_CHARACTER_LIST)("raw %s is escaped", (character) => {
      const result = repairMarkdownV2(`a ${character} b`);

      expect(result.text).toBe(`a \\${character} b`);
      expect(result.repairList).toHaveLength(1);
      expect(result.repairList[0]).toMatchObject({ index: 2, character });
    });

    it.each(RESERVED_CHARACTER_LIST)("escaped %s is kept", (character) => {
      const text = `a \\${character} b`;

      expect(repairMarkdownV2(text)).toEqual({ text, repairList: [] });
    });
  });

  describe("unpaired and misnested markers", () => {
    it.each([
      ["bold", "*x", "\\*x"],
      ["italic", "_x", "\\_x"],
      ["code", "`x", "\\`x"],
      ["strikethrough", "~x", "\\~x"],
      ["link bracket", "[x", "\\[x"],
      ["bracket without url", "[x] y", "\\[x\\] y"],
      ["spoiler", "||x", "\\|\\|x"],
      ["underline", "__x", "\\_\\_x"],
      ["unclosed pre fence", "```a", "\\```a"],
    ])("unpaired %s", (_name, input, expected) => {
      const result = repairMarkdownV2(input);

      expect(result.text).toBe(expected);
      expect(result.repairList.length).toBeGreaterThan(0);
    });

    it("escapes misnested markers", () => {
      const result = repairMarkdownV2("*a _b* c_");

      expect(result.text).toBe("\\*a _b\\* c_");
      expect(result.repairList).toEqual([
        { index: 0, character: "*", reason: "unpaired_marker" },
        { index: 5, character: "*", reason: "misnested_marker" },
      ]);
    });

    it("escapes a line-start > while an entity from an earlier line is open", () => {
      expect(repairMarkdownV2("*a\n>b*")).toEqual({
        text: "*a\n\\>b*",
        repairList: [{ index: 3, character: ">", reason: "unescaped_reserved" }],
      });
      expect(repairMarkdownV2("*a\n**>b*").text).toBe("*a\n**\\>b*");
      expect(repairMarkdownV2("*a*\n>b").text).toBe("*a*\n>b");
    });

    it("reads __ greedily in ___x___", () => {
      expect(repairMarkdownV2("___x___").text).toBe("\\_\\__x\\_\\__");
    });

    it("escapes a dangling backslash", () => {
      expect(repairMarkdownV2("a\\")).toEqual({
        text: "a\\\\",
        repairList: [{ index: 1, character: "\\", reason: "dangling_backslash" }],
      });
      expect(repairMarkdownV2("a\\é").text).toBe("a\\\\é");
    });

    it("escapes the ! of an emoji definition with a non-emoji url and keeps the link", () => {
      expect(repairMarkdownV2("![x](https://a.b)").text).toBe("\\![x](https://a.b)");
    });
  });

  describe("allowedMarkupList", () => {
    it.each([
      ["~x~", "\\~x\\~"],
      ["||x||", "\\|\\|x\\|\\|"],
      ["[a](http://b.c)", "\\[a\\]\\(http://b\\.c\\)"],
      ["__x__", "\\_\\_x\\_\\_"],
      [">quote", "\\>quote"],
      ["```\nx```", "\\```\nx\\```"],
    ])("escapes disallowed %s", (input, expected) => {
      const result = repairMarkdownV2(input, RUBBER_OPTIONS);

      expect(result.text).toBe(expected);
      expect(result.repairList.every(({ reason }) => reason === "disallowed_markup" || reason === "unescaped_reserved")).toBe(true);
    });

    it.each(["*b*", "_i_", "`c`"])("keeps allowed %s", (text) => {
      expect(repairMarkdownV2(text, RUBBER_OPTIONS)).toEqual({ text, repairList: [] });
    });
  });

  describe("idempotency over a pseudo-random corpus", () => {
    const fuzzCorpus = buildFuzzCorpus();

    it.each([
      ["default options", undefined],
      ["rubber options", RUBBER_OPTIONS],
    ])("%s", (_name, options) => {
      for (const input of fuzzCorpus) {
        const first = repairMarkdownV2(input, options);
        const second = repairMarkdownV2(first.text, options);

        expect({ input, text: second.text, repairList: second.repairList }).toEqual({ input, text: first.text, repairList: [] });
        // Escaping never deletes: the plain reading of the repaired text is the plain reading of the input.
        expect({ input, plain: stripMarkdownV2(first.text, options) }).toEqual({ input, plain: stripMarkdownV2(input, options) });
      }
    });
  });

  it.each(MARKDOWN_V2_CORPUS_CASE_LIST)("corpus case $name", ({ input, repaired }) => {
    const result = repairMarkdownV2(input);

    expect(result.text).toBe(repaired);
    expect(result.repairList.length === 0).toBe(input === repaired);
    expect(repairMarkdownV2(repaired)).toEqual({ text: repaired, repairList: [] });
  });

  it("corpus cases are distinct and at most 40", () => {
    const inputSet = new Set(MARKDOWN_V2_CORPUS_CASE_LIST.map(({ input }) => input));

    expect(MARKDOWN_V2_CORPUS_CASE_LIST.length).toBeLessThanOrEqual(40);
    expect(inputSet.size).toBe(MARKDOWN_V2_CORPUS_CASE_LIST.length);
  });
});

describe("stripMarkdownV2", () => {
  it.each([
    ["caption", "*Trade closed* `BLESSUSDT`\nPnL \\-1\\.77%", "Trade closed BLESSUSDT\nPnL -1.77%"],
    ["link", "see [site](https://a.b)\\!", "see site!"],
    ["pre with language", "```ts\nx = 1\n```", "x = 1\n"],
    ["quote", ">a\n>b", "a\nb"],
    ["unpaired marker kept as text", "(a *b", "(a *b"],
  ])("%s", (_name, input, expected) => {
    expect(stripMarkdownV2(input)).toBe(expected);
  });
});
