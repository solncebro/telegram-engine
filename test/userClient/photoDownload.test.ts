import { downloadTelegramPhoto } from "../../src/userClient/photoDownload";
import { buildChannelMessage } from "./telegramMessageFixture";

describe("downloadTelegramPhoto", () => {
  it("returns null for a message without a photo and does not download", async () => {
    const downloadMedia = jest.fn();

    const result = await downloadTelegramPhoto({
      message: buildChannelMessage({ id: 1, text: "no photo" }),
      downloadMedia,
      maxAttemptCount: 2,
    });

    expect(result).toBeNull();
    expect(downloadMedia).not.toHaveBeenCalled();
  });

  it("returns the downloaded bytes of a photo", async () => {
    const photoBuffer = Buffer.from([1, 2, 3]);
    const downloadMedia = jest.fn().mockResolvedValue(photoBuffer);

    const result = await downloadTelegramPhoto({
      message: buildChannelMessage({ id: 2, hasPhoto: true }),
      downloadMedia,
      maxAttemptCount: 2,
    });

    expect(result).toBe(photoBuffer);
  });

  it("retries an empty download and fails after the attempts are spent", async () => {
    const downloadMedia = jest.fn().mockResolvedValue(Buffer.alloc(0));

    await expect(
      downloadTelegramPhoto({
        message: buildChannelMessage({ id: 3, hasPhoto: true }),
        downloadMedia,
        maxAttemptCount: 1,
      }),
    ).rejects.toThrow("Telegram returned an empty photo for message 3");
  });
});
