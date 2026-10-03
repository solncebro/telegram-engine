import { buildCommandNameFromKey, parseYesNoArgument } from "../../src/command/commandArgument";

describe("parseYesNoArgument", () => {
  it.each([
    ["yes", true],
    ["TRUE", true],
    [" no ", false],
    ["False", false],
    ["maybe", null],
    ["", null],
  ])("parses %p as %p", (value, expected) => {
    expect(parseYesNoArgument(value)).toBe(expected);
  });
});

describe("buildCommandNameFromKey", () => {
  it.each([
    ["baseVolume", "base_volume"],
    ["isTradingEnabled", "is_trading_enabled"],
    ["leverage", "leverage"],
    ["maxOpenPositionCount", "max_open_position_count"],
  ])("turns %p into %p", (key, expected) => {
    expect(buildCommandNameFromKey(key)).toBe(expected);
  });
});
