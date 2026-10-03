import { Api } from "telegram";
import { returnBigInt } from "telegram/Helpers";

interface BuildChannelMessageArgs {
  id: number;
  channelId?: string;
  text?: string;
  groupedId?: string;
  replyToMessageId?: number;
  hasPhoto?: boolean;
  date?: number;
  editDate?: number;
}

const buildChannelMessage = (args: BuildChannelMessageArgs): Api.Message =>
  new Api.Message({
    id: args.id,
    peerId: new Api.PeerChannel({ channelId: returnBigInt(args.channelId ?? "1234567") }),
    date: args.date ?? 1_700_000_000,
    editDate: args.editDate,
    message: args.text ?? "",
    groupedId: args.groupedId === undefined ? undefined : returnBigInt(args.groupedId),
    replyTo:
      args.replyToMessageId === undefined
        ? undefined
        : new Api.MessageReplyHeader({ replyToMsgId: args.replyToMessageId }),
    media: args.hasPhoto
      ? new Api.MessageMediaPhoto({ photo: new Api.PhotoEmpty({ id: returnBigInt(args.id) }) })
      : undefined,
  });

export { buildChannelMessage };
