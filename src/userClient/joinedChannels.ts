import { Api } from "telegram";

import type { TelegramDialogLike, TelegramJoinedChannel } from "../types/userClient.types";

/**
 * Channels and supergroups of the account's dialog list. A private channel joined through a paid bot or a
 * one-time link has no reusable invite — this list is the only way to find its id afterwards.
 */
const mapJoinedChannelList = (dialogList: TelegramDialogLike[]): TelegramJoinedChannel[] =>
  dialogList.flatMap((dialog) => {
    const entity = dialog.entity;

    if (!(entity instanceof Api.Channel) || entity.left === true) {
      return [];
    }

    return [
      {
        chatId: `-100${entity.id.toString()}`,
        title: entity.title,
        isBroadcast: entity.broadcast === true,
      },
    ];
  });

export { mapJoinedChannelList };
