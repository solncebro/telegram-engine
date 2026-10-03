import { Api } from "telegram";
import { RPCError } from "telegram/errors";
import { returnBigInt } from "telegram/Helpers";

import {
  mapChatInviteError,
  mapChatInviteResult,
  mapImportChatInviteError,
  mapImportChatInviteResult,
} from "../../src/userClient/inviteResult";

const buildChannel = (): Api.Channel =>
  new Api.Channel({
    id: returnBigInt("2233445566"),
    title: "Signals",
    photo: new Api.ChatPhotoEmpty(),
    date: 1_700_000_000,
  });

describe("mapChatInviteResult", () => {
  it("maps an already joined channel to member with the marked chat id", () => {
    expect(mapChatInviteResult(new Api.ChatInviteAlready({ chat: buildChannel() }))).toEqual({
      status: "member",
      chatId: "-1002233445566",
      title: "Signals",
    });
  });

  it("maps an invite of a chat the account is not in", () => {
    const invite = new Api.ChatInvite({
      title: "Private signals",
      photo: new Api.PhotoEmpty({ id: returnBigInt(1) }),
      participantsCount: 1500,
      color: 0,
      channel: true,
      requestNeeded: true,
    });

    expect(mapChatInviteResult(invite)).toEqual({
      status: "notMember",
      chatId: null,
      title: "Private signals",
      participantsCount: 1500,
      isRequestNeeded: true,
      isChannel: true,
    });
  });

  it("maps a peek invite to not member with the known chat id", () => {
    expect(mapChatInviteResult(new Api.ChatInvitePeek({ chat: buildChannel(), expires: 1 }))).toEqual({
      status: "notMember",
      chatId: "-1002233445566",
      title: "Signals",
      participantsCount: null,
      isRequestNeeded: false,
      isChannel: true,
    });
  });
});

describe("mapChatInviteError", () => {
  it("turns an expired invite into an invalid result", () => {
    const error = new RPCError("INVITE_HASH_EXPIRED", new Api.messages.CheckChatInvite({ hash: "x" }), 400);

    expect(mapChatInviteError(error)).toEqual({ status: "invalid", reason: "INVITE_HASH_EXPIRED" });
  });

  it("rethrows unrelated errors", () => {
    expect(() => mapChatInviteError(new Error("network down"))).toThrow("network down");
  });
});

describe("mapImportChatInviteResult", () => {
  it("reads the joined chat from the updates", () => {
    const updates = new Api.Updates({ updates: [], users: [], chats: [buildChannel()], date: 1, seq: 0 });

    expect(mapImportChatInviteResult(updates)).toEqual({
      status: "joined",
      chatId: "-1002233445566",
      title: "Signals",
    });
  });

  it("maps the join request and already-member errors", () => {
    expect(mapImportChatInviteError(new Error("400: INVITE_REQUEST_SENT"))).toEqual({ status: "requestSent" });
    expect(mapImportChatInviteError(new Error("400: USER_ALREADY_PARTICIPANT"))).toEqual({ status: "alreadyMember" });
    expect(() => mapImportChatInviteError(new Error("other"))).toThrow("other");
  });
});
