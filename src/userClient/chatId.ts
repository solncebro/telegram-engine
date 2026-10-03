const CHANNEL_CHAT_ID_PREFIX = "-100";

const toBareChannelId = (chatId: string): string => {
  const trimmedChatId = chatId.trim();

  if (trimmedChatId.startsWith(CHANNEL_CHAT_ID_PREFIX)) {
    return trimmedChatId.slice(CHANNEL_CHAT_ID_PREFIX.length);
  }

  return trimmedChatId;
};

const toMarkedChannelChatId = (chatId: string): string => {
  const trimmedChatId = chatId.trim();

  if (trimmedChatId.startsWith("-")) {
    return trimmedChatId;
  }

  return `${CHANNEL_CHAT_ID_PREFIX}${trimmedChatId}`;
};

const isSameChannelChatId = (leftChatId: string, rightChatId: string): boolean =>
  toBareChannelId(leftChatId) === toBareChannelId(rightChatId);

export { toBareChannelId, toMarkedChannelChatId, isSameChannelChatId };
