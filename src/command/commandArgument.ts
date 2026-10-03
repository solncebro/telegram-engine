const YES_ARGUMENT_LIST = ["yes", "true"];
const NO_ARGUMENT_LIST = ["no", "false"];
const UPPERCASE_LETTER_PATTERN = /([A-Z])/g;

const parseYesNoArgument = (value: string): boolean | null => {
  const lowerValue = value.trim().toLowerCase();

  if (YES_ARGUMENT_LIST.includes(lowerValue)) {
    return true;
  }

  if (NO_ARGUMENT_LIST.includes(lowerValue)) {
    return false;
  }

  return null;
};

const buildCommandNameFromKey = (key: string): string =>
  key.replace(UPPERCASE_LETTER_PATTERN, "_$1").toLowerCase();

export { parseYesNoArgument, buildCommandNameFromKey };
