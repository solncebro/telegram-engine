import type { Api } from "telegram";
import type { IterMessagesParams } from "telegram/client/messages";

import type { IterateTelegramMessagePageListArgs } from "../types/userClient.types";
import { pause } from "../utils/pause";
import { runTelegramRequestWithRetry } from "./requestRetry";

const DEFAULT_HISTORY_PAGE_SIZE = 100;
const DEFAULT_PAUSE_BETWEEN_PAGES_MS = 500;
const DEFAULT_MAX_ATTEMPT_COUNT = 5;

async function* iterateTelegramMessagePageList(
  args: IterateTelegramMessagePageListArgs,
): AsyncGenerator<Api.Message> {
  let offsetMessageId = args.afterMessageId ?? 0;
  let isFirstPage = true;

  while (true) {
    const requestParams: Partial<IterMessagesParams> = {
      limit: args.pageSize ?? DEFAULT_HISTORY_PAGE_SIZE,
      reverse: true,
      offsetId: offsetMessageId,
    };

    if (
      isFirstPage &&
      offsetMessageId === 0 &&
      args.startFromDateUnix !== undefined
    ) {
      requestParams.offsetDate = args.startFromDateUnix;
    }

    const pageList = await runTelegramRequestWithRetry({
      operationName: `history page after message ${offsetMessageId}`,
      maxAttemptCount: args.maxAttemptCount ?? DEFAULT_MAX_ATTEMPT_COUNT,
      execute: () => args.fetchPage(requestParams),
      onLog: args.onLog,
    });

    isFirstPage = false;

    if (pageList.length === 0) {
      return;
    }

    for (const message of pageList) {
      yield message;
    }

    offsetMessageId = pageList[pageList.length - 1].id;

    await pause(args.pauseBetweenPagesMs ?? DEFAULT_PAUSE_BETWEEN_PAGES_MS);
  }
}

export { DEFAULT_MAX_ATTEMPT_COUNT, iterateTelegramMessagePageList };
