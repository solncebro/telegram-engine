import type { DownloadTelegramPhotoArgs } from "../types/userClient.types";
import { isPhotoMessage } from "./messageNormalizer";
import { runTelegramRequestWithRetry } from "./requestRetry";

const downloadTelegramPhoto = async (
  args: DownloadTelegramPhotoArgs,
): Promise<Buffer | null> => {
  if (!isPhotoMessage(args.message)) {
    return null;
  }

  return runTelegramRequestWithRetry({
    operationName: `photo download of message ${args.message.id}`,
    maxAttemptCount: args.maxAttemptCount,
    onLog: args.onLog,
    execute: async () => {
      const downloaded = await args.downloadMedia(args.message);

      if (!Buffer.isBuffer(downloaded) || downloaded.length === 0) {
        throw new Error(`Telegram returned an empty photo for message ${args.message.id}`);
      }

      return downloaded;
    },
  });
};

export { downloadTelegramPhoto };

