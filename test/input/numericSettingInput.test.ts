import {
  createNumericSettingInput,
  validateNumericSettingValue,
} from "../../src/input/numericSettingInput";

type TestSettingKey = "volume" | "leverage" | "cooldown";

const createInput = () => {
  const saveValue = jest.fn().mockResolvedValue(undefined);
  const onSaved = jest.fn();
  const input = createNumericSettingInput<TestSettingKey>({
    settingConfigByKey: {
      volume: { label: "Volume", hint: "USDT per trade" },
      leverage: { label: "Leverage", isIntegerRequired: true, min: 1, max: 20 },
      cooldown: { label: "Cooldown", isZeroAllowed: true },
    },
    saveValue,
    onSaved,
  });

  return { input, saveValue, onSaved };
};

describe("createNumericSettingInput", () => {
  it("returns the prompt with the hint and remembers the pending key", () => {
    const { input } = createInput();

    expect(input.beginEdit("1", "volume")).toBe('Enter a new value for "Volume"\nUSDT per trade');
    expect(input.getPendingKey("1")).toBe("volume");
  });

  it("saves a valid value, clears the state and calls onSaved", async () => {
    const { input, saveValue, onSaved } = createInput();

    input.beginEdit("1", "volume");

    const result = await input.handleText({ chatId: "1", text: " 25.5 " });

    expect(result).toEqual({ kind: "saved", key: "volume", value: 25.5 });
    expect(saveValue).toHaveBeenCalledWith({ chatId: "1", key: "volume", value: 25.5 });
    expect(onSaved).toHaveBeenCalledWith({ chatId: "1", key: "volume", value: 25.5 });
    expect(input.getPendingKey("1")).toBeNull();
  });

  it("rejects zero unless allowed and keeps waiting for a new number", async () => {
    const { input, saveValue } = createInput();

    input.beginEdit("1", "volume");

    expect(await input.handleText({ chatId: "1", text: "0" })).toEqual({
      kind: "invalid",
      key: "volume",
      errorText: "A positive number is required. Send the number again.",
    });
    expect(saveValue).not.toHaveBeenCalled();
    expect(input.getPendingKey("1")).toBe("volume");

    input.beginEdit("1", "cooldown");

    expect(await input.handleText({ chatId: "1", text: "0" })).toEqual({ kind: "saved", key: "cooldown", value: 0 });
  });

  it("checks whole numbers and bounds", async () => {
    const { input } = createInput();

    input.beginEdit("1", "leverage");

    expect(await input.handleText({ chatId: "1", text: "2.5" })).toMatchObject({ errorText: "A whole number is required. Send the number again." });
    expect(await input.handleText({ chatId: "1", text: "25" })).toMatchObject({ errorText: "The value must be at most 20. Send the number again." });
    expect(await input.handleText({ chatId: "1", text: "10" })).toEqual({ kind: "saved", key: "leverage", value: 10 });
  });

  it("ignores text when nothing is pending and commands while pending", async () => {
    const { input, saveValue } = createInput();

    expect(await input.handleText({ chatId: "1", text: "5" })).toEqual({ kind: "notPending" });

    input.beginEdit("1", "volume");

    expect(await input.handleText({ chatId: "1", text: "/menu" })).toEqual({ kind: "notPending" });
    expect(saveValue).not.toHaveBeenCalled();
  });

  it("forgets the pending edit on cancel", async () => {
    const { input } = createInput();

    input.beginEdit("1", "volume");
    input.cancel("1");

    expect(await input.handleText({ chatId: "1", text: "5" })).toEqual({ kind: "notPending" });
  });

  it("returns null for an unknown key", () => {
    const { input } = createInput();

    expect(input.beginEdit("1", "unknown" as TestSettingKey)).toBeNull();
  });
});

describe("validateNumericSettingValue", () => {
  it("rejects non-numbers and negatives", () => {
    expect(validateNumericSettingValue(Number("abc"), { label: "x" })).toBe("A number is required.");
    expect(validateNumericSettingValue(-1, { label: "x", isZeroAllowed: true })).toBe("A number ≥ 0 is required (0 disables it).");
    expect(validateNumericSettingValue(0.5, { label: "x", min: 1 })).toBe("The value must be at least 1.");
    expect(validateNumericSettingValue(3, { label: "x" })).toBeNull();
  });
});

describe("createNumericSettingInput with a custom textSet", () => {
  const russianTextSet = {
    numberRequired: "Нужно число.",
    zeroOrMoreRequired: "Нужно число ≥ 0 (0 выключает).",
    positiveRequired: "Нужно положительное число.",
    wholeRequired: "Нужно целое число.",
    atLeast: (min: number) => `Значение должно быть не меньше ${min}.`,
    atMost: (max: number) => `Значение должно быть не больше ${max}.`,
    sendAgain: "Отправьте число ещё раз.",
    prompt: (config: { label: string }) => `Новое значение для «${config.label}»`,
  };

  const createRussianInput = () => {
    const saveValue = jest.fn().mockResolvedValue(undefined);
    const input = createNumericSettingInput<TestSettingKey>({
      settingConfigByKey: {
        volume: { label: "Объём", hint: "USDT за сделку" },
        leverage: { label: "Плечо", isIntegerRequired: true, min: 5, max: 20 },
        cooldown: { label: "Пауза", isZeroAllowed: true },
      },
      saveValue,
      textSet: russianTextSet,
    });

    return { input, saveValue };
  };

  it("uses the custom prompt text", () => {
    const { input } = createRussianInput();

    expect(input.beginEdit("1", "volume")).toBe("Новое значение для «Объём»");
  });

  it("uses the custom error text for every error kind and the tail", async () => {
    const { input } = createRussianInput();

    input.beginEdit("1", "volume");
    expect(await input.handleText({ chatId: "1", text: "" })).toEqual({
      kind: "invalid",
      key: "volume",
      errorText: "Нужно число. Отправьте число ещё раз.",
    });
    expect(await input.handleText({ chatId: "1", text: "0" })).toEqual({
      kind: "invalid",
      key: "volume",
      errorText: "Нужно положительное число. Отправьте число ещё раз.",
    });

    input.beginEdit("1", "cooldown");
    expect(await input.handleText({ chatId: "1", text: "-1" })).toEqual({
      kind: "invalid",
      key: "cooldown",
      errorText: "Нужно число ≥ 0 (0 выключает). Отправьте число ещё раз.",
    });

    input.beginEdit("1", "leverage");
    expect(await input.handleText({ chatId: "1", text: "2.5" })).toEqual({
      kind: "invalid",
      key: "leverage",
      errorText: "Нужно целое число. Отправьте число ещё раз.",
    });
    expect(await input.handleText({ chatId: "1", text: "3" })).toEqual({
      kind: "invalid",
      key: "leverage",
      errorText: "Значение должно быть не меньше 5. Отправьте число ещё раз.",
    });
    expect(await input.handleText({ chatId: "1", text: "25" })).toEqual({
      kind: "invalid",
      key: "leverage",
      errorText: "Значение должно быть не больше 20. Отправьте число ещё раз.",
    });
  });
});

describe("createNumericSettingInput with isCommaDecimalAccepted", () => {
  const createInputWithFlag = (isCommaDecimalAccepted: boolean) => {
    const saveValue = jest.fn().mockResolvedValue(undefined);
    const input = createNumericSettingInput<TestSettingKey>({
      settingConfigByKey: {
        volume: { label: "Volume" },
        leverage: { label: "Leverage", isIntegerRequired: true, min: 1, max: 20 },
        cooldown: { label: "Cooldown", isZeroAllowed: true },
      },
      saveValue,
      isCommaDecimalAccepted,
    });

    return { input, saveValue };
  };

  it("rejects a comma decimal by default", async () => {
    const { input } = createInputWithFlag(false);

    input.beginEdit("1", "volume");

    expect(await input.handleText({ chatId: "1", text: "0,1" })).toEqual({
      kind: "invalid",
      key: "volume",
      errorText: "A number is required. Send the number again.",
    });
  });

  it("accepts a comma decimal as 0.1 when the flag is on", async () => {
    const { input, saveValue } = createInputWithFlag(true);

    input.beginEdit("1", "volume");

    expect(await input.handleText({ chatId: "1", text: "0,1" })).toEqual({
      kind: "saved",
      key: "volume",
      value: 0.1,
    });
    expect(saveValue).toHaveBeenCalledWith({ chatId: "1", key: "volume", value: 0.1 });
  });

  it("still rejects a multi-comma value with the flag on", async () => {
    const { input } = createInputWithFlag(true);

    input.beginEdit("1", "volume");

    expect(await input.handleText({ chatId: "1", text: "1,2,3" })).toEqual({
      kind: "invalid",
      key: "volume",
      errorText: "A number is required. Send the number again.",
    });
  });
});
