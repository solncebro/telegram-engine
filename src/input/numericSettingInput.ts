import type {
  CreateNumericSettingInputArgs,
  NumericSettingConfig,
  NumericSettingInput,
  NumericSettingInputResult,
  NumericSettingTextSet,
  HandleSettingTextArgs,
} from "../types/input.types";
import { createInputStateManager } from "./inputStateManager";
import { validatePositiveNumber } from "./inputValidator";

const EDIT_NUMERIC_SETTING_ACTION = "editNumericSetting";
const COMMAND_PREFIX = "/";
// People type the decimal comma ("0,1"); a plain "1,2,3" must still be rejected as not a number.
const COMMA_DECIMAL_PATTERN = /^-?\d+,\d+$/;

const DEFAULT_NUMERIC_SETTING_TEXT_SET: NumericSettingTextSet = {
  numberRequired: "A number is required.",
  zeroOrMoreRequired: "A number ≥ 0 is required (0 disables it).",
  positiveRequired: "A positive number is required.",
  wholeRequired: "A whole number is required.",
  atLeast: (min) => `The value must be at least ${min}.`,
  atMost: (max) => `The value must be at most ${max}.`,
  sendAgain: "Send the number again.",
  prompt: (config) => {
    const hintLine = config.hint ? `\n${config.hint}` : "";

    return `Enter a new value for "${config.label}"${hintLine}`;
  },
};

const validateNumericSettingValue = (
  value: number,
  config: NumericSettingConfig,
  textSet: NumericSettingTextSet = DEFAULT_NUMERIC_SETTING_TEXT_SET,
): string | null => {
  if (!Number.isFinite(value)) {
    return textSet.numberRequired;
  }

  if (config.isZeroAllowed) {
    if (value < 0) {
      return textSet.zeroOrMoreRequired;
    }
  } else if (!validatePositiveNumber(value)) {
    return textSet.positiveRequired;
  }

  if (config.isIntegerRequired && !Number.isInteger(value)) {
    return textSet.wholeRequired;
  }

  if (config.min !== undefined && value < config.min) {
    return textSet.atLeast(config.min);
  }

  if (config.max !== undefined && value > config.max) {
    return textSet.atMost(config.max);
  }

  return null;
};

const buildNumericSettingPromptText = (
  config: NumericSettingConfig,
  textSet: NumericSettingTextSet = DEFAULT_NUMERIC_SETTING_TEXT_SET,
): string => textSet.prompt(config);

const createNumericSettingInput = <TKey extends string>(
  args: CreateNumericSettingInputArgs<TKey>,
): NumericSettingInput<TKey> => {
  const inputStateManager = createInputStateManager<
    typeof EDIT_NUMERIC_SETTING_ACTION,
    Record<"key", TKey>
  >();
  const textSet: NumericSettingTextSet = { ...DEFAULT_NUMERIC_SETTING_TEXT_SET, ...args.textSet };

  const readConfig = (key: string): NumericSettingConfig | null =>
    Object.prototype.hasOwnProperty.call(args.settingConfigByKey, key)
      ? args.settingConfigByKey[key as TKey]
      : null;

  const beginEdit = (chatId: string, key: TKey): string | null => {
    const config = readConfig(key);

    if (config === null) {
      return null;
    }

    inputStateManager.set(chatId, {
      action: EDIT_NUMERIC_SETTING_ACTION,
      callbackData: { key },
    });

    return buildNumericSettingPromptText(config, textSet);
  };

  const handleText = async ({
    chatId,
    text,
  }: HandleSettingTextArgs): Promise<NumericSettingInputResult<TKey>> => {
    const key = inputStateManager.get(chatId)?.callbackData?.key;
    const trimmedText = text.trim();

    if (key === undefined || trimmedText.startsWith(COMMAND_PREFIX)) {
      return { kind: "notPending" };
    }

    const config = readConfig(key);

    if (config === null) {
      inputStateManager.delete(chatId);

      return { kind: "notPending" };
    }

    const numericText = args.isCommaDecimalAccepted && COMMA_DECIMAL_PATTERN.test(trimmedText)
      ? trimmedText.replace(",", ".")
      : trimmedText;
    const value = Number(numericText);
    const errorText = trimmedText === "" ? textSet.numberRequired : validateNumericSettingValue(value, config, textSet);

    if (errorText !== null) {
      return { kind: "invalid", key, errorText: `${errorText} ${textSet.sendAgain}` };
    }

    await args.saveValue({ chatId, key, value });
    inputStateManager.delete(chatId);
    await args.onSaved?.({ chatId, key, value });

    return { kind: "saved", key, value };
  };

  const cancel = (chatId: string): void => {
    inputStateManager.delete(chatId);
  };

  const getPendingKey = (chatId: string): TKey | null =>
    inputStateManager.get(chatId)?.callbackData?.key ?? null;

  return { beginEdit, handleText, cancel, getPendingKey };
};

export {
  validateNumericSettingValue,
  buildNumericSettingPromptText,
  createNumericSettingInput,
  DEFAULT_NUMERIC_SETTING_TEXT_SET,
};
