import type {
  CreateLiveAlbumAssemblerArgs,
  GroupableTelegramMessage,
  LiveAlbumAssembler,
  PendingTelegramAlbum,
  PushAlbumPartArgs,
} from "../types/userClient.types";

const DEFAULT_ALBUM_WAIT_MS = 1500;

const readGroupedId = (message: GroupableTelegramMessage): string | null => {
  if (message.groupedId === undefined || message.groupedId === null) {
    return null;
  }

  return message.groupedId.toString();
};

const sortByMessageId = <TMessage extends GroupableTelegramMessage>(
  messageList: TMessage[],
): TMessage[] => [...messageList].sort((left, right) => left.id - right.id);

async function* iterateAssembledPostList<
  TMessage extends GroupableTelegramMessage,
>(source: AsyncIterable<TMessage>): AsyncGenerator<TMessage[]> {
  let bufferedMessageList: TMessage[] = [];
  let bufferedGroupedId: string | null = null;

  for await (const message of source) {
    const groupedId = readGroupedId(message);
    const isSamePost = bufferedGroupedId !== null && groupedId === bufferedGroupedId;

    if (isSamePost) {
      bufferedMessageList.push(message);

      continue;
    }

    if (bufferedMessageList.length > 0) {
      yield sortByMessageId(bufferedMessageList);
    }

    bufferedMessageList = [message];
    bufferedGroupedId = groupedId;
  }

  if (bufferedMessageList.length > 0) {
    yield sortByMessageId(bufferedMessageList);
  }
}

const createLiveAlbumAssembler = <TMessage extends GroupableTelegramMessage>(
  args: CreateLiveAlbumAssemblerArgs<TMessage>,
): LiveAlbumAssembler<TMessage> => {
  const pendingAlbumByKey = new Map<string, PendingTelegramAlbum<TMessage>>();

  const emitAlbum = (key: string): void => {
    const pendingAlbum = pendingAlbumByKey.get(key);

    if (!pendingAlbum) {
      return;
    }

    clearTimeout(pendingAlbum.timer);
    pendingAlbumByKey.delete(key);
    args.onAlbumReady(sortByMessageId(pendingAlbum.partList));
  };

  const scheduleEmit = (key: string): NodeJS.Timeout => {
    const timer = setTimeout(() => emitAlbum(key), args.waitMs);

    timer.unref();

    return timer;
  };

  const push = ({ chatId, message }: PushAlbumPartArgs<TMessage>): boolean => {
    const groupedId = readGroupedId(message);

    if (groupedId === null) {
      return false;
    }

    const key = `${chatId}:${groupedId}`;
    const pendingAlbum = pendingAlbumByKey.get(key);

    if (!pendingAlbum) {
      pendingAlbumByKey.set(key, {
        partList: [message],
        timer: scheduleEmit(key),
      });

      return true;
    }

    clearTimeout(pendingAlbum.timer);
    pendingAlbum.partList.push(message);
    pendingAlbum.timer = scheduleEmit(key);

    return true;
  };

  const flushAll = (): void => {
    for (const key of [...pendingAlbumByKey.keys()]) {
      emitAlbum(key);
    }
  };

  const getPendingCount = (): number => pendingAlbumByKey.size;

  return { push, flushAll, getPendingCount };
};

export {
  DEFAULT_ALBUM_WAIT_MS,
  readGroupedId,
  iterateAssembledPostList,
  createLiveAlbumAssembler,
};
