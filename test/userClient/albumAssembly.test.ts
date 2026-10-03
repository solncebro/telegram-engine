import {
  createLiveAlbumAssembler,
  iterateAssembledPostList,
} from "../../src/userClient/albumAssembly";
import type { GroupableTelegramMessage } from "../../src/types/userClient.types";

interface TestMessage extends GroupableTelegramMessage {
  id: number;
  groupedId?: string;
}

async function* createMessageSource(messageList: TestMessage[]): AsyncGenerator<TestMessage> {
  for (const message of messageList) {
    yield message;
  }
}

const collectPostList = async (messageList: TestMessage[]): Promise<number[][]> => {
  const postList: number[][] = [];

  for await (const postMessageList of iterateAssembledPostList(createMessageSource(messageList))) {
    postList.push(postMessageList.map((message) => message.id));
  }

  return postList;
};

describe("iterateAssembledPostList", () => {
  it("keeps every message of an album in one post", async () => {
    const postList = await collectPostList([
      { id: 1, groupedId: "a" },
      { id: 2, groupedId: "a" },
      { id: 3, groupedId: "a" },
    ]);

    expect(postList).toEqual([[1, 2, 3]]);
  });

  it("keeps an album together even when it spans several history pages", async () => {
    const postList = await collectPostList([
      { id: 98 },
      { id: 99, groupedId: "album" },
      { id: 100, groupedId: "album" },
      { id: 101, groupedId: "album" },
      { id: 102, groupedId: "album" },
      { id: 103 },
    ]);

    expect(postList).toEqual([[98], [99, 100, 101, 102], [103]]);
  });

  it("treats messages without a group as separate posts", async () => {
    expect(await collectPostList([{ id: 10 }, { id: 11 }])).toEqual([[10], [11]]);
  });

  it("separates two albums that follow each other", async () => {
    const postList = await collectPostList([
      { id: 1, groupedId: "first" },
      { id: 2, groupedId: "first" },
      { id: 3, groupedId: "second" },
      { id: 4, groupedId: "second" },
    ]);

    expect(postList).toEqual([[1, 2], [3, 4]]);
  });

  it("returns messages of a post sorted by id", async () => {
    const postList = await collectPostList([
      { id: 5, groupedId: "a" },
      { id: 3, groupedId: "a" },
      { id: 4, groupedId: "a" },
    ]);

    expect(postList).toEqual([[3, 4, 5]]);
  });

  it("yields nothing for an empty history", async () => {
    expect(await collectPostList([])).toEqual([]);
  });
});

describe("createLiveAlbumAssembler", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("does not buffer a message without a group", () => {
    const onAlbumReady = jest.fn();
    const assembler = createLiveAlbumAssembler<TestMessage>({ waitMs: 1500, onAlbumReady });

    expect(assembler.push({ chatId: "-1001", message: { id: 1 } })).toBe(false);
    expect(assembler.getPendingCount()).toBe(0);
  });

  it("emits all parts of an album once after the wait", () => {
    const onAlbumReady = jest.fn();
    const assembler = createLiveAlbumAssembler<TestMessage>({ waitMs: 1500, onAlbumReady });

    assembler.push({ chatId: "-1001", message: { id: 12, groupedId: "g" } });
    jest.advanceTimersByTime(1000);
    assembler.push({ chatId: "-1001", message: { id: 11, groupedId: "g" } });
    jest.advanceTimersByTime(1000);

    expect(onAlbumReady).not.toHaveBeenCalled();

    jest.advanceTimersByTime(600);

    expect(onAlbumReady).toHaveBeenCalledTimes(1);
    expect(onAlbumReady.mock.calls[0][0].map((message: TestMessage) => message.id)).toEqual([11, 12]);
    expect(assembler.getPendingCount()).toBe(0);
  });

  it("keeps albums of different chats apart even with the same group id", () => {
    const onAlbumReady = jest.fn();
    const assembler = createLiveAlbumAssembler<TestMessage>({ waitMs: 100, onAlbumReady });

    assembler.push({ chatId: "-1001", message: { id: 1, groupedId: "g" } });
    assembler.push({ chatId: "-1002", message: { id: 2, groupedId: "g" } });
    jest.advanceTimersByTime(100);

    expect(onAlbumReady).toHaveBeenCalledTimes(2);
  });

  it("emits pending albums immediately on flush", () => {
    const onAlbumReady = jest.fn();
    const assembler = createLiveAlbumAssembler<TestMessage>({ waitMs: 1500, onAlbumReady });

    assembler.push({ chatId: "-1001", message: { id: 1, groupedId: "g" } });
    assembler.flushAll();

    expect(onAlbumReady).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5000);

    expect(onAlbumReady).toHaveBeenCalledTimes(1);
  });
});
