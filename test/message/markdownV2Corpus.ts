/**
 * Distinct MarkdownV2 cases, one per parsing rule of repairMarkdownV2, with the expected repaired text.
 * Shared so the same list can be replayed against the real Telegram API: every "repaired" text must be accepted,
 * and every case whose input equals its repaired text must be accepted as it is.
 *
 * Checked live (2026-11-18). Known differences that are NOT bugs, do not "fix" them:
 * - A message made ONLY of "**", "____", an empty code span or "[](http://a.b)" is refused with
 *   "text must be non-empty": the whole message is empty after parsing, not an entity error.
 *   Empty entities inside other text (the cases below) were not checked live.
 * - Raw "a\\" (dangling backslash) and raw "[x]" are accepted by Telegram; repairMarkdownV2 escapes them anyway.
 *   Stricter than Telegram and harmless, kept on purpose.
 */
interface MarkdownV2CorpusCase {
  name: string;
  input: string;
  repaired: string;
}

const MARKDOWN_V2_CORPUS_CASE_LIST: MarkdownV2CorpusCase[] = [
  { name: "raw_close_bracket", input: "a ] b", repaired: "a \\] b" },
  { name: "raw_open_paren", input: "a ( b", repaired: "a \\( b" },
  { name: "raw_close_paren", input: "a ) b", repaired: "a \\) b" },
  { name: "raw_greater_mid_line", input: "a > b", repaired: "a \\> b" },
  { name: "raw_hash", input: "#tag", repaired: "\\#tag" },
  { name: "raw_plus", input: "1 + 1", repaired: "1 \\+ 1" },
  { name: "raw_minus", input: "-5", repaired: "\\-5" },
  { name: "raw_equals", input: "a = b", repaired: "a \\= b" },
  { name: "raw_single_pipe", input: "a | b", repaired: "a \\| b" },
  { name: "raw_braces", input: "{a}", repaired: "\\{a\\}" },
  { name: "raw_dot", input: "end.", repaired: "end\\." },
  { name: "raw_exclamation", input: "hi!", repaired: "hi\\!" },
  { name: "unpaired_open_bracket", input: "[x", repaired: "\\[x" },
  { name: "unpaired_bold", input: "*x", repaired: "\\*x" },
  { name: "unpaired_italic", input: "_x", repaired: "\\_x" },
  { name: "unpaired_strikethrough", input: "~x", repaired: "\\~x" },
  { name: "unpaired_backtick", input: "`x", repaired: "\\`x" },
  { name: "unpaired_spoiler", input: "||x", repaired: "\\|\\|x" },
  { name: "unpaired_underline", input: "__x", repaired: "\\_\\_x" },
  { name: "bold", input: "*bold*", repaired: "*bold*" },
  { name: "italic", input: "_italic_", repaired: "_italic_" },
  { name: "underline", input: "__underline__", repaired: "__underline__" },
  { name: "strikethrough", input: "~strike~", repaired: "~strike~" },
  { name: "spoiler", input: "||spoiler||", repaired: "||spoiler||" },
  { name: "code_with_reserved_content", input: "`a (b). -c`", repaired: "`a (b). -c`" },
  { name: "pre_with_language", input: "```ts\nconst a = (1);\n```", repaired: "```ts\nconst a = (1);\n```" },
  { name: "link", input: "[site](https://example.com/a_b)", repaired: "[site](https://example.com/a_b)" },
  { name: "link_url_with_parens", input: "[x](https://example.com/p(1\\))", repaired: "[x](https://example.com/p(1\\))" },
  { name: "blockquote", input: ">quote line\nnormal", repaired: ">quote line\nnormal" },
  { name: "expandable_blockquote", input: "**>first\n>last||", repaired: "**>first\n>last||" },
  { name: "quote_inside_open_bold", input: "*a\n>b*", repaired: "*a\n\\>b*" },
  { name: "misnested_markers", input: "*a _b* c_", repaired: "\\*a _b\\* c_" },
  { name: "triple_underscore", input: "___x___", repaired: "\\_\\__x\\_\\__" },
  { name: "empty_bold", input: "a**b", repaired: "a**b" },
  { name: "empty_underline", input: "a____b", repaired: "a____b" },
  { name: "empty_code", input: "a``b", repaired: "a``b" },
  { name: "dangling_backslash", input: "a\\", repaired: "a\\\\" },
  { name: "pre_escaped_text", input: "PnL \\-1\\.77% \\(net\\) \\_ \\* \\[ \\] \\~ \\` \\> \\# \\+ \\= \\| \\{ \\} \\! \\\\ \\a", repaired: "PnL \\-1\\.77% \\(net\\) \\_ \\* \\[ \\] \\~ \\` \\> \\# \\+ \\= \\| \\{ \\} \\! \\\\ \\a" },
  { name: "incident_caption", input: "*Trade closed* `BLESSUSDT`\nPnL \\-1\\.77%\n(other asset or fills outside read window)", repaired: "*Trade closed* `BLESSUSDT`\nPnL \\-1\\.77%\n\\(other asset or fills outside read window\\)" },
  { name: "multi_line_caption", input: "*Trade closed* `BLESSUSDT`\n*PnL _\\-1\\.77%_*\n_12:00:01 UTC_", repaired: "*Trade closed* `BLESSUSDT`\n*PnL _\\-1\\.77%_*\n_12:00:01 UTC_" },
];

export { MARKDOWN_V2_CORPUS_CASE_LIST };
export type { MarkdownV2CorpusCase };
