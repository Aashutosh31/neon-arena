import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { io, type Socket } from "socket.io-client";
import type {
  ClientToServerEvents,
  GameStatePayload,
  RoomAction,
  RoomState,
  ServerToClientEvents,
} from "../shared/types";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

function action(client: Client, request: RoomAction): Promise<string | null> {
  return client.timeout(2000).emitWithAck("room_action", request);
}

function next<T>(subscribe: (listener: (payload: T) => void) => void): Promise<T> {
  return new Promise((resolve) => subscribe(resolve));
}

test("private room capacity, readiness, bot fill, results, and rematch", { timeout: 15000 }, async (t) => {
  const listener = createServer().listen(0);
  await once(listener, "listening");
  const address = listener.address();
  const origin = "https://neon-arena-battle.vercel.app";
  assert(address && typeof address !== "string");
  await new Promise<void>((resolve) => listener.close(() => resolve()));
  const server = spawn(process.execPath, [
    "--import", "tsx", "--input-type=module", "--eval",
    `const systemTime = Date.now;
     let offset = 0;
     Date.now = () => systemTime() + offset;
     process.on("message", (advance) => { offset += advance; });
     await import("./server/index.ts");`,
  ], {
    env: {
      ...process.env, PORT: String(address.port), SERVE_CLIENT: "false",
      CORS_ORIGIN: `${origin}/`, CORS_ORIGIN_REGEX: "",
    },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  t.after(() => server.kill());
  await once(server.stdout!, "data");

  const handshake = `http://127.0.0.1:${address.port}/socket.io/?EIO=4&transport=polling`;
  const rejected = await fetch(handshake, { headers: { Origin: `${origin}.example.org` } });
  assert.equal(rejected.ok, false);

  const connect = async (): Promise<Client> => {
    const client: Client = io(`http://127.0.0.1:${address.port}`, {
      reconnection: false,
      extraHeaders: { Origin: origin },
      forceNew: true,
    });
    t.after(() => client.disconnect());
    await new Promise<void>((resolve, reject) => {
      client.once("connect", resolve);
      client.once("connect_error", reject);
    });
    return client;
  };
  const host = await connect();
  const guest = await connect();
  const extra = await connect();
  assert.match((await action(guest, { type: "join", code: "BAD", name: "Guest" }))!, /not found/);
  const created = next<RoomState>((fn) => host.once("room_state", fn));
  assert.equal(await action(host, { type: "create", name: "Host" }), null);
  const { code } = await created;
  assert.match(code, /^[A-Z2-9]{6}$/);

  assert.equal(await action(host, { type: "settings", teamSize: 1, botFill: false }), null);
  assert.match((await action(host, { type: "start" }))!, /Both sides/);
  const joined = next<RoomState>((fn) => guest.once("room_state", fn));
  assert.equal(await action(guest, { type: "join", code: code.toLowerCase(), name: "Guest" }), null);
  assert.deepEqual((await joined).members.map(({ team }) => team), ["alpha", "bravo"]);
  assert.match((await action(extra, { type: "join", code, name: "Extra" }))!, /full/);
  assert.match((await action(guest, { type: "team", team: "alpha" }))!, /side is full/);
  assert.match((await action(guest, { type: "settings", teamSize: 4, botFill: true }))!, /host/);
  assert.match((await action(guest, { type: "start" }))!, /host/);
  assert.match((await action(host, { type: "start" }))!, /ready/);

  for (const teamSize of [2, 3, 4] as const) {
    assert.equal(await action(host, { type: "settings", teamSize, botFill: false }), null);
  }
  assert.equal(await action(guest, { type: "team", team: "alpha" }), null);
  assert.match((await action(host, { type: "settings", teamSize: 1, botFill: false }))!, /larger/);
  assert.equal(await action(guest, { type: "team", team: "bravo" }), null);
  assert.equal(await action(host, { type: "settings", teamSize: 2, botFill: false }), null);

  async function start() {
    assert.equal(await action(guest, { type: "ready", ready: true }), null);
    const state = next<GameStatePayload>((fn) => guest.once("game_state", fn));
    assert.equal(await action(host, { type: "start" }), null);
    return state;
  }
  const noFill = await start();
  assert.equal(noFill.mode, "tdm");
  assert.equal(noFill.players.length, 2);
  assert(noFill.players.every((player) => !player.isBot));
  const breach = (socket: Client) => next<GameStatePayload>((resolve) => {
    const onState = (state: GameStatePayload) => {
      if (!state.damage?.some(id => id > 0)) return;
      socket.off("game_state", onState);
      resolve(state);
    };
    socket.on("game_state", onState);
  });
  const hostView = breach(host), guestView = breach(guest);
  const position = noFill.players.find(player => player.id === host.id)!.position;
  host.emit("player_throw_grenade", {
    direction: { x: 7.5 - position.x, y: 0, z: 53 - position.z },
  });
  assert.deepEqual((await hostView).damage, (await guestView).damage);
  assert.match((await action(extra, { type: "join", code, name: "Extra" }))!, /reopen/);

  const results = next<RoomState>((fn) => guest.once("room_state", fn));
  const ended = next<GameStatePayload>((resolve) => {
    const onState = (state: GameStatePayload) => {
      if (!state.matchOver) return;
      guest.off("game_state", onState);
      resolve(state);
    };
    guest.on("game_state", onState);
  });
  server.send(200_000);
  assert.equal((await results).phase, "results");
  await ended;
  const noRestart = next<GameStatePayload>((fn) => guest.once("game_state", fn));
  server.send(10_000);
  assert.equal((await noRestart).matchOver, true);
  assert.match((await action(guest, { type: "rematch" }))!, /host/);
  const reopened = next<RoomState>((fn) => guest.once("room_state", fn));
  assert.equal(await action(host, { type: "rematch" }), null);
  assert.equal((await reopened).code, code);
  assert.match((await action(host, { type: "start" }))!, /ready/);
  assert.equal(await action(host, { type: "settings", teamSize: 3, botFill: true }), null);
  const rematch = await start();
  assert.equal(rematch.damage, undefined);
  assert.equal(rematch.matchOver, false);
  for (const team of ["alpha", "bravo"]) {
    const players = rematch.players.filter((player) => player.team === team);
    assert.equal(players.length, 3);
    assert.equal(players.filter((player) => player.isBot).length, 2);
  }
  const transferred = next<RoomState>((fn) => guest.once("room_state", fn));
  host.disconnect();
  assert.equal((await transferred).hostId, guest.id);
  assert.equal(await action(guest, { type: "rematch" }), null);
  guest.disconnect();
  // A subsequent connection proves the server has processed the closed socket.
  const newGuest = await connect();
  assert.match((await action(newGuest, { type: "join", code, name: "New Guest" }))!, /not found/);

  const publicQueue = next((fn) => newGuest.once("queue_status", fn));
  newGuest.emit("queue_join", { mode: "tdm", name: "Public TDM" });
  await publicQueue;
  assert.match((await action(newGuest, { type: "create", name: "Busy" }))!, /public matchmaking/);
  const publicMatch = next<GameStatePayload>((fn) => newGuest.once("game_state", fn));
  server.send(8000);
  assert.equal((await publicMatch).mode, "tdm");

  const ffa = next<GameStatePayload>((fn) => extra.once("game_state", fn));
  const ffaQueue = next((fn) => extra.once("queue_status", fn));
  extra.emit("queue_join", { mode: "ffa", name: "Public FFA" });
  await ffaQueue;
  server.send(8000);
  const ffaState = await ffa;
  assert.equal(ffaState.mode, "ffa");
  assert.equal(ffaState.players.filter(({ isBot }) => isBot).length, 7);
});
