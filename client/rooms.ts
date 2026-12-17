import type { RoomAction, RoomState, RoomTeam, RoomTeamSize } from "../shared/types";

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export class RoomPanel {
  private readonly overlay = element("friends");
  private readonly entry = element<HTMLFormElement>("room-entry");
  private readonly lobby = element("room-lobby");
  private readonly code = element<HTMLInputElement>("room-code-input");
  private readonly callsign = element<HTMLInputElement>("room-callsign");
  private readonly link = element<HTMLInputElement>("room-link");
  private readonly size = element<HTMLSelectElement>("room-size");
  private readonly bots = element<HTMLInputElement>("room-bots");
  private readonly ready = element<HTMLButtonElement>("room-ready");
  private readonly start = element<HTMLButtonElement>("room-start");
  private readonly leave = element("room-leave");
  private readonly rematch = document.querySelectorAll<HTMLButtonElement>(".room-rematch");
  private state: RoomState | null = null;
  private id = "";

  bind(send: (action: RoomAction) => void, leave: () => void): void {
    element("room-create").onclick = () => send({ type: "create", name: this.callsign.value });
    this.entry.onsubmit = (event) => {
      event.preventDefault();
      send({ type: "join", code: this.code.value, name: this.callsign.value });
    };
    this.leave.onclick = leave;
    element("room-copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(this.link.value);
        this.message("Invite link copied.");
      } catch {
        this.link.focus();
        this.link.select();
        this.message("Copy the selected link, or share the room code.");
      }
    };
    const settings = () => send({
      type: "settings",
      teamSize: Number(this.size.value) as RoomTeamSize,
      botFill: this.bots.checked,
    });
    this.size.onchange = settings;
    this.bots.onchange = settings;
    for (const team of ["alpha", "bravo"] as const) {
      element(`room-join-${team}`).onclick = () => send({ type: "team", team });
    }
    this.ready.onclick = () => {
      const member = this.state?.members.find(({ id }) => id === this.id);
      if (member) send({ type: "ready", ready: !member.ready });
    };
    this.start.onclick = () => send({ type: "start" });
    for (const button of this.rematch) button.onclick = () => send({ type: "rematch" });
  }

  open(name: string, code = ""): void {
    this.callsign.value = name;
    this.code.value = code;
    this.render(null, "");
    this.setVisible(true);
  }

  setVisible(visible: boolean): void {
    this.overlay.classList.toggle("visible", visible);
  }

  setPending(pending: boolean): void {
    this.entry.querySelectorAll("button").forEach((button) => { button.disabled = pending; });
  }

  message(text: string): void {
    element("room-status").textContent = text;
  }

  render(state: RoomState | null, id: string): void {
    this.state = state;
    this.id = id;
    this.entry.hidden = !!state;
    this.lobby.hidden = !state;
    this.leave.textContent = state ? "LEAVE ROOM" : "BACK TO MENU";
    const host = state?.hostId === id;
    for (const button of this.rematch) button.hidden = !host;
    const resultStatus = element("room-result-status");
    resultStatus.hidden = state?.phase !== "results";
    resultStatus.textContent = host
      ? "Open the lobby to play again with the same code."
      : "Waiting for the host to reopen the lobby.";
    if (!state) {
      this.message("");
      return;
    }
    const member = state.members.find((entry) => entry.id === id);
    const invite = new URL(location.href);
    invite.searchParams.set("room", state.code);
    this.link.value = invite.href;
    element("room-code").textContent = state.code;
    this.size.value = `${state.teamSize}`;
    this.bots.checked = state.botFill;
    this.size.disabled = this.bots.disabled = !host;
    for (const team of ["alpha", "bravo"] as const) this.renderSide(state, team);
    this.ready.hidden = host;
    this.ready.textContent = member?.ready ? "NOT READY" : "READY";
    this.start.hidden = !host;
    const waiting = state.members.some((entry) => entry.id !== id && !entry.ready);
    const awaitingOpponent = !state.botFill && !state.members.some((entry) => entry.team !== member?.team);
    this.start.disabled = waiting || awaitingOpponent;
    const hint = awaitingOpponent
      ? "Both sides need a human player, or the host can enable bot fill."
      : waiting && host
        ? "Waiting for players to ready up."
        : "";
    this.message([state.notice, hint].filter(Boolean).join(" "));
  }

  private renderSide(state: RoomState, team: RoomTeam): void {
    const list = element(`room-${team}`);
    list.replaceChildren();
    const members = state.members.filter((member) => member.team === team);
    for (const member of members) {
      const row = document.createElement("li");
      const role = member.id === state.hostId ? "Host" : member.ready ? "Ready" : "Not ready";
      row.textContent = `${member.name}${member.id === this.id ? " (you)" : ""} · Human · ${role}`;
      list.append(row);
    }
    for (let i = members.length; i < state.teamSize; i += 1) {
      const row = document.createElement("li");
      row.textContent = state.botFill ? "Bot at start" : "Open slot";
      list.append(row);
    }
    element<HTMLButtonElement>(`room-join-${team}`).disabled =
      members.length >= state.teamSize || members.some(({ id }) => id === this.id);
  }
}
