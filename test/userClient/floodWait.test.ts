import { FloodWaitError, SlowModeWaitError } from "telegram/errors";
import { Api } from "telegram";

import { extractRequiredWaitSeconds } from "../../src/userClient/floodWait";

describe("extractRequiredWaitSeconds", () => {
  it("reads the pause length from the error the library actually throws", () => {
    const error = new FloodWaitError({ request: new Api.help.GetConfig(), capture: 300 });

    expect(extractRequiredWaitSeconds(error)).toBe(300);
  });

  it("recognises the wording used by the library even without the error class", () => {
    const error = new Error("A wait of 42 seconds is required (caused by messages.GetHistory)");

    expect(extractRequiredWaitSeconds(error)).toBe(42);
  });

  it("does not rely on the FLOOD_WAIT marker being present in the text", () => {
    const error = new FloodWaitError({ request: new Api.help.GetConfig(), capture: 120 });

    expect(error.message.includes("FLOOD_WAIT")).toBe(false);
    expect(extractRequiredWaitSeconds(error)).toBe(120);
  });

  it("still understands the raw FLOOD_WAIT wording", () => {
    expect(extractRequiredWaitSeconds(new Error("FLOOD_WAIT_17"))).toBe(17);
  });

  it("reads the pause length for slow mode", () => {
    const error = new SlowModeWaitError({ request: new Api.help.GetConfig(), capture: 60 });

    expect(extractRequiredWaitSeconds(error)).toBe(60);
  });

  it("returns nothing for errors that are not about waiting", () => {
    expect(extractRequiredWaitSeconds(new Error("connection closed"))).toBeUndefined();
    expect(extractRequiredWaitSeconds(undefined)).toBeUndefined();
  });
});
