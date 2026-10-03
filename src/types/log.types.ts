type LeveledLogLevel = "info" | "warn" | "error";

type LeveledLogFunction = (
  level: LeveledLogLevel,
  message: string,
  data?: Record<string, unknown>,
) => void;

export type { LeveledLogLevel, LeveledLogFunction };
