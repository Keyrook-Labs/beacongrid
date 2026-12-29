// The directory's capability strip and live audit: the Top-6 declared actions, their exact
// filter, and the random pick among CORS-reachable sites.
import assert from "node:assert/strict";
import test from "node:test";
import { DIRECTORY, FEATURED } from "../site/directory-data.js";
import { declaresAction, localPeers, pickReachablePeer, snapshotTier, topDeclaredActions } from "../site/registry-core.js";

const ENTRIES = [...localPeers("http://127.0.0.1:8082/"), ...FEATURED, ...DIRECTORY];
const byCountThenName = (a, b) => b.sites - a.sites || (a.name < b.name ? -1 : 1);

test("the Top-6 declared actions of the listed sites are the six most declared", () => {
  const sitesDeclaring = (name) => ENTRIES.filter((e) => declaresAction(e, name)).length;
  const all = [...new Set(ENTRIES.flatMap((e) => e.snapshot?.agentTools || []))].map((name) => ({ name, sites: sitesDeclaring(name) }));
  const top = topDeclaredActions(ENTRIES);
  assert.equal(top.length, 6);
  assert.deepEqual(top, all.sort(byCountThenName).slice(0, 6));
});

test("a site counts once per action, ties go by name, and the limit holds", () => {
  const site = (agentTools) => ({ snapshot: { agentTools } });
  const entries = [site(["b", "b", "a"]), site(["b"]), site(["c"]), site(["a"]), site(undefined), {}];
  assert.deepEqual(topDeclaredActions(entries, 3), [{ name: "a", sites: 2 }, { name: "b", sites: 2 }, { name: "c", sites: 1 }]);
  assert.deepEqual(topDeclaredActions(entries, 1), [{ name: "a", sites: 2 }]);
  assert.deepEqual(topDeclaredActions([]), []);
});

test("a capability chip matches the exact action name only", () => {
  const entry = { snapshot: { agentTools: ["get_desk_state"] } };
  assert.equal(declaresAction(entry, "get_desk_state"), true);
  assert.equal(declaresAction(entry, "get_desk"), false);
  assert.equal(declaresAction({}, "get_desk_state"), false);
});

test("the random audit picks among CORS-reachable sites that declare a bridge and skips the excluded one", () => {
  const pool = ENTRIES.filter((e) => snapshotTier(e) === "reachable" && e.snapshot.bridgeShares);
  assert.ok(pool.length > 250);
  assert.equal(pickReachablePeer(ENTRIES, { random: () => 0 }), pool[0]);
  assert.equal(pickReachablePeer(ENTRIES, { random: () => 0.999999 }), pool.at(-1));
  assert.equal(pickReachablePeer(ENTRIES, { exclude: pool[0].id, random: () => 0 }), pool[1]);
  for (let i = 0; i < 500; i++) {
    const peer = pickReachablePeer(ENTRIES, { exclude: pool[0].id });
    assert.deepEqual([snapshotTier(peer), peer.snapshot.bridgeShares], ["reachable", true]);
    assert.ok(!peer.local && peer.id !== pool[0].id);
  }
});

test("the random audit returns null when no reachable site is left", () => {
  const [only] = ENTRIES.filter((e) => snapshotTier(e) === "reachable");
  assert.equal(pickReachablePeer([only], { exclude: only.id }), null);
  assert.equal(pickReachablePeer(ENTRIES.filter((e) => snapshotTier(e) !== "reachable")), null);
});

test("the random audit falls back to any reachable site only when none declares a bridge", () => {
  const site = (id, bridgeShares) => ({ id, snapshot: { status: "reachable", bridgeShares } });
  const entries = [site("plain", null), site("bridged", true), site("also-plain", false)];
  for (const random of [() => 0, () => 0.999999]) assert.equal(pickReachablePeer(entries, { random }).id, "bridged");
  assert.equal(pickReachablePeer(entries, { exclude: "bridged", random: () => 0 }).id, "plain");
  assert.equal(pickReachablePeer(entries, { exclude: "bridged", random: () => 0.999999 }).id, "also-plain");
});
