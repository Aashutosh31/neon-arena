import { randomInt } from "node:crypto";
import { sanitizeName } from "../shared/game";
import type { RoomAction, RoomState, RoomTeam } from "../shared/types";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export class PrivateRooms {
  private readonly rooms = new Map<string, RoomState>();
  private readonly membership = new Map<string, RoomState>();

  constructor(
    private readonly publish: (room: RoomState) => void,
    private readonly startMatch: (room: RoomState) => void,
    private readonly stopMatch: (room: RoomState) => void,
  ) {}

  has(id: string): boolean {
    return this.membership.has(id);
  }

  handle(id: string, action: RoomAction | null): string | null {
    const room = this.membership.get(id);
    if (action?.type === "create" || action?.type === "join") {
      if (room) return "Leave your current room first.";
      return this.enter(id, action);
    }
    if (!room) return "You are not in a room.";
    const member = room.members.find((entry) => entry.id === id)!;
    const host = room.hostId === id;

    if (action?.type === "rematch") {
      if (!host) return "Only the host can reopen the lobby.";
      if (room.phase === "lobby") return "The lobby is already open.";
      this.stopMatch(room);
      room.phase = "lobby";
      this.resetReady(room);
      this.update(room, "Lobby reopened. Your invite code still works.");
      return null;
    }
    if (room.phase !== "lobby") return "Wait for the host to reopen the lobby.";

    switch (action?.type) {
      case "settings": {
        if (!host) return "Only the host can change room settings.";
        const { teamSize, botFill } = action;
        if (![1, 2, 3, 4].includes(teamSize) || typeof botFill !== "boolean") {
          return "Choose a valid team size and bot setting.";
        }
        if (this.count(room, "alpha") > teamSize || this.count(room, "bravo") > teamSize) {
          return "Move players to open sides or choose a larger team size.";
        }
        if (room.teamSize === teamSize && room.botFill === botFill) return null;
        room.teamSize = teamSize;
        room.botFill = botFill;
        this.resetReady(room);
        break;
      }
      case "team":
        if (action.team !== "alpha" && action.team !== "bravo") return "Choose Cyan or Ember.";
        if (member.team === action.team) return null;
        if (this.count(room, action.team) >= room.teamSize) return "That side is full.";
        member.team = action.team;
        this.resetReady(room);
        break;
      case "ready":
        if (typeof action.ready !== "boolean") return "Choose ready or not ready.";
        member.ready = action.ready;
        break;
      case "start":
        if (!host) return "Only the host can start the match.";
        if (room.members.some((entry) => entry.id !== id && !entry.ready)) {
          return "Wait for everyone to ready up.";
        }
        if (!room.botFill && (!this.count(room, "alpha") || !this.count(room, "bravo"))) {
          return "Both sides need a human player when bot fill is off.";
        }
        room.phase = "playing";
        this.update(room, "");
        this.startMatch(room);
        return null;
      default:
        return "Unknown room action.";
    }
    this.update(room, "");
    return null;
  }

  finish(code: string): void {
    const room = this.rooms.get(code);
    if (room?.phase === "playing") {
      room.phase = "results";
      this.update(room, "");
    }
  }

  leave(id: string): void {
    const room = this.membership.get(id);
    if (!room) return;
    this.membership.delete(id);
    const member = room.members.find((entry) => entry.id === id)!;
    room.members = room.members.filter((entry) => entry !== member);
    if (!room.members.length) {
      this.stopMatch(room);
      this.rooms.delete(room.code);
      return;
    }
    if (room.hostId === id) {
      room.hostId = room.members[0].id;
      this.update(room, `${member.name} left. ${room.members[0].name} is now the host.`);
    } else {
      this.update(room, `${member.name} left the room.`);
    }
  }

  private enter(id: string, action: Extract<RoomAction, { type: "create" | "join" }>): string | null {
    let room: RoomState | undefined;
    if (action.type === "create") {
      let code: string;
      do {
        code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
      } while (this.rooms.has(code));
      room = { code, hostId: id, teamSize: 2, botFill: false, phase: "lobby", members: [], notice: "" };
      this.rooms.set(code, room);
    } else {
      const code = typeof action.code === "string" ? action.code.trim().toUpperCase() : "";
      room = this.rooms.get(code);
      if (!room) return "Room not found. Check the code or ask for a new link.";
      if (room.phase !== "lobby") return "Match in progress or finished. Ask the host to reopen the lobby.";
      if (room.members.length >= room.teamSize * 2) return "That room is full.";
    }
    const name = sanitizeName(action.name);
    const team = this.count(room, "alpha") <= this.count(room, "bravo") ? "alpha" : "bravo";
    room.members.push({ id, name, team, ready: false });
    this.membership.set(id, room);
    this.update(room, `${name} joined.`);
    return null;
  }

  private count(room: RoomState, team: RoomTeam): number {
    return room.members.filter((entry) => entry.team === team).length;
  }

  private resetReady(room: RoomState): void {
    for (const member of room.members) member.ready = false;
  }

  private update(room: RoomState, notice: string): void {
    room.notice = notice;
    this.publish(room);
  }
}
