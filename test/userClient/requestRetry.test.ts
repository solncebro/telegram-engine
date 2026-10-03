import { runTelegramRequestWithRetry } from "../../src/userClient/requestRetry";

describe("runTelegramRequestWithRetry", () => {
  it("returns the result of the first successful attempt", async () => {
    const execute = jest.fn().mockResolvedValue("done");

    const result = await runTelegramRequestWithRetry({
      operationName: "test",
      maxAttemptCount: 3,
      baseRetryDelayMs: 1,
      execute,
    });

    expect(result).toBe("done");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("retries a failing operation and succeeds on a later attempt", async () => {
    const execute = jest
      .fn()
      .mockRejectedValueOnce(new Error("network glitch"))
      .mockRejectedValueOnce(new Error("network glitch"))
      .mockResolvedValue(3);
    const onLog = jest.fn();

    const result = await runTelegramRequestWithRetry({
      operationName: "test",
      maxAttemptCount: 5,
      baseRetryDelayMs: 1,
      execute,
      onLog,
    });

    expect(result).toBe(3);
    expect(execute).toHaveBeenCalledTimes(3);
    expect(onLog).toHaveBeenCalledWith(
      "warn",
      "Telegram request attempt failed, retrying",
      expect.objectContaining({ failedAttemptCount: 1, error: "network glitch" }),
    );
  });

  it("gives up after the configured number of attempts and reports the last error", async () => {
    const execute = jest.fn().mockRejectedValue(new Error("permanent failure"));

    await expect(
      runTelegramRequestWithRetry({
        operationName: "test",
        maxAttemptCount: 3,
        baseRetryDelayMs: 1,
        execute,
      }),
    ).rejects.toThrow("permanent failure");
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("waits out a requested pause without spending an attempt", async () => {
    jest.useFakeTimers();

    const waitError = new Error("A wait of 0 seconds is required (caused by messages.GetHistory)");
    const execute = jest
      .fn()
      .mockRejectedValueOnce(waitError)
      .mockRejectedValueOnce(waitError)
      .mockRejectedValueOnce(waitError)
      .mockResolvedValue("finally");

    const resultPromise = runTelegramRequestWithRetry({
      operationName: "test",
      maxAttemptCount: 2,
      baseRetryDelayMs: 1,
      execute,
    });

    await jest.advanceTimersByTimeAsync(5000);

    await expect(resultPromise).resolves.toBe("finally");
    expect(execute).toHaveBeenCalledTimes(4);
    jest.useRealTimers();
  });

  it("stops when the total requested pause exceeds the limit", async () => {
    const execute = jest.fn().mockRejectedValue(new Error("FLOOD_WAIT_100"));

    await expect(
      runTelegramRequestWithRetry({
        operationName: "history",
        maxAttemptCount: 2,
        maxCumulativeWaitSeconds: 50,
        execute,
      }),
    ).rejects.toThrow("history: Telegram keeps requiring pauses, 100 seconds waited in total");
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
