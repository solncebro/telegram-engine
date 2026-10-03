import type { Api } from "telegram";

import { iterateTelegramMessagePageList } from "../../src/userClient/messagePager";
import { buildChannelMessage } from "./telegramMessageFixture";

const collectIdList = async (source: AsyncGenerator<Api.Message>): Promise<number[]> => {
  const idList: number[] = [];

  for await (const message of source) {
    idList.push(message.id);
  }

  return idList;
};

describe("iterateTelegramMessagePageList", () => {
  it("pages ascending starting after the given message id", async () => {
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce([buildChannelMessage({ id: 11 }), buildChannelMessage({ id: 12 })])
      .mockResolvedValueOnce([buildChannelMessage({ id: 13 })])
      .mockResolvedValueOnce([]);

    const idList = await collectIdList(
      iterateTelegramMessagePageList({ fetchPage, afterMessageId: 10, pageSize: 2, pauseBetweenPagesMs: 0 }),
    );

    expect(idList).toEqual([11, 12, 13]);
    expect(fetchPage.mock.calls.map((call) => call[0])).toEqual([
      { limit: 2, reverse: true, offsetId: 10 },
      { limit: 2, reverse: true, offsetId: 12 },
      { limit: 2, reverse: true, offsetId: 13 },
    ]);
  });

  it("uses the start date only on the first page when no message id is given", async () => {
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce([buildChannelMessage({ id: 5 })])
      .mockResolvedValueOnce([]);

    await collectIdList(
      iterateTelegramMessagePageList({ fetchPage, startFromDateUnix: 1_700_000_000, pauseBetweenPagesMs: 0 }),
    );

    expect(fetchPage.mock.calls[0][0]).toEqual({ limit: 100, reverse: true, offsetId: 0, offsetDate: 1_700_000_000 });
    expect(fetchPage.mock.calls[1][0]).toEqual({ limit: 100, reverse: true, offsetId: 5 });
  });

  it("retries a failed page request", async () => {
    const fetchPage = jest
      .fn()
      .mockRejectedValueOnce(new Error("A wait of 0 seconds is required"))
      .mockResolvedValueOnce([buildChannelMessage({ id: 1 })])
      .mockResolvedValueOnce([]);

    const idList = await collectIdList(iterateTelegramMessagePageList({ fetchPage, pauseBetweenPagesMs: 0 }));

    expect(idList).toEqual([1]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });
});
