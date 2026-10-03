import { createConnectionWatchdog } from "../../src/userClient/connectionWatchdog";

const createFakeConnection = () => {
  let isAlive = true;

  return {
    setAlive: (value: boolean) => {
      isAlive = value;
    },
    probe: jest.fn(async () => {
      if (!isAlive) {
        throw new Error("connection dropped");
      }
    }),
    reconnect: jest.fn(async (): Promise<void> => undefined),
  };
};

describe("createConnectionWatchdog", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("does nothing while the probe succeeds", async () => {
    const connection = createFakeConnection();
    const onConnectionLost = jest.fn();
    const watchdog = createConnectionWatchdog({
      intervalMs: 1000,
      probeTimeoutMs: 100,
      probe: connection.probe,
      reconnect: connection.reconnect,
      onConnectionLost,
    });

    await watchdog.checkNow();

    expect(connection.reconnect).not.toHaveBeenCalled();
    expect(onConnectionLost).not.toHaveBeenCalled();
    expect(watchdog.isHealthy()).toBe(true);
  });

  it("reconnects on a failed probe and reports lost then restored", async () => {
    const connection = createFakeConnection();
    const onConnectionLost = jest.fn();
    const onConnectionRestored = jest.fn();

    connection.reconnect.mockImplementation(async () => connection.setAlive(true));

    const watchdog = createConnectionWatchdog({
      intervalMs: 1000,
      probeTimeoutMs: 100,
      probe: connection.probe,
      reconnect: connection.reconnect,
      onConnectionLost,
      onConnectionRestored,
    });

    connection.setAlive(false);
    await watchdog.checkNow();

    expect(onConnectionLost).toHaveBeenCalledWith(expect.objectContaining({ message: "connection dropped" }));
    expect(connection.reconnect).toHaveBeenCalledTimes(1);
    expect(onConnectionRestored).toHaveBeenCalledTimes(1);
    expect(watchdog.isHealthy()).toBe(true);
  });

  it("stays lost while reconnect fails, reports lost once and restores later", async () => {
    const connection = createFakeConnection();
    const onConnectionLost = jest.fn();
    const onConnectionRestored = jest.fn();
    const watchdog = createConnectionWatchdog({
      intervalMs: 1000,
      probeTimeoutMs: 100,
      probe: connection.probe,
      reconnect: connection.reconnect,
      onConnectionLost,
      onConnectionRestored,
    });

    connection.setAlive(false);
    await watchdog.checkNow();
    await watchdog.checkNow();

    expect(watchdog.isHealthy()).toBe(false);
    expect(onConnectionLost).toHaveBeenCalledTimes(1);
    expect(connection.reconnect).toHaveBeenCalledTimes(2);
    expect(onConnectionRestored).not.toHaveBeenCalled();

    connection.setAlive(true);
    await watchdog.checkNow();

    expect(watchdog.isHealthy()).toBe(true);
    expect(onConnectionRestored).toHaveBeenCalledTimes(1);
  });

  it("treats a hanging probe as a lost connection", async () => {
    jest.useFakeTimers();

    const onConnectionLost = jest.fn();
    const watchdog = createConnectionWatchdog({
      intervalMs: 1000,
      probeTimeoutMs: 50,
      probe: () => new Promise<void>(() => undefined),
      reconnect: async () => undefined,
      onConnectionLost,
    });

    const checkPromise = watchdog.checkNow();

    await jest.advanceTimersByTimeAsync(200);
    await checkPromise;

    expect(onConnectionLost).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Telegram probe timed out after 50 ms" }),
    );
  });

  it("probes on the interval and stops on stop()", async () => {
    jest.useFakeTimers();

    const connection = createFakeConnection();
    const watchdog = createConnectionWatchdog({
      intervalMs: 1000,
      probeTimeoutMs: 100,
      probe: connection.probe,
      reconnect: connection.reconnect,
    });

    watchdog.start();
    await jest.advanceTimersByTimeAsync(3000);

    expect(connection.probe).toHaveBeenCalledTimes(3);

    watchdog.stop();
    await jest.advanceTimersByTimeAsync(3000);

    expect(connection.probe).toHaveBeenCalledTimes(3);
  });

  it("isolates a failing lost handler", async () => {
    const connection = createFakeConnection();
    const onLog = jest.fn();
    const watchdog = createConnectionWatchdog({
      intervalMs: 1000,
      probeTimeoutMs: 100,
      probe: connection.probe,
      reconnect: async () => connection.setAlive(true),
      onConnectionLost: () => {
        throw new Error("handler broke");
      },
      onLog,
    });

    connection.setAlive(false);
    await watchdog.checkNow();

    expect(watchdog.isHealthy()).toBe(true);
    expect(onLog).toHaveBeenCalledWith("error", "onConnectionLost handler failed", { error: "handler broke" });
  });
});
