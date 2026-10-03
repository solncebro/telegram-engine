import { Api } from "telegram";
import { returnBigInt } from "telegram/Helpers";

import { mapJoinedChannelList } from "../../src/userClient/joinedChannels";

const buildChannel = (args: { id: string; title: string; broadcast?: boolean; left?: boolean }): Api.Channel =>
  new Api.Channel({
    id: returnBigInt(args.id),
    title: args.title,
    photo: new Api.ChatPhotoEmpty(),
    date: 1_700_000_000,
    broadcast: args.broadcast,
    left: args.left,
  });

describe("mapJoinedChannelList", () => {
  it("keeps channels and supergroups with marked ids, drops users, basic groups and left channels", () => {
    const dialogList = [
      { entity: buildChannel({ id: "2233445566", title: "𝐃𝐫.𝐏𝐫𝐨𝐟𝐢𝐭 - 𝐕𝐈𝐏", broadcast: true }) },
      { entity: buildChannel({ id: "3344556677", title: "Chat", broadcast: false }) },
      { entity: buildChannel({ id: "4455667788", title: "Gone", broadcast: true, left: true }) },
      { entity: new Api.Chat({ id: returnBigInt("5"), title: "Small group", photo: new Api.ChatPhotoEmpty(), participantsCount: 3, date: 1, version: 1 }) },
      { entity: undefined },
    ];

    expect(mapJoinedChannelList(dialogList)).toEqual([
      { chatId: "-1002233445566", title: "𝐃𝐫.𝐏𝐫𝐨𝐟𝐢𝐭 - 𝐕𝐈𝐏", isBroadcast: true },
      { chatId: "-1003344556677", title: "Chat", isBroadcast: false },
    ]);
  });
});
