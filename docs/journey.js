// The four-step trust journey for one peer, shown in the ribbon above BeaconGrid's tabs:
// select it, probe it live, test-call its bridge, pin a signed receipt. No DOM:
// page-ui.js renders it and the Node tests check it.

export const STEPS = Object.freeze([
  Object.freeze({ id: "select", title: "Select peer" }),
  Object.freeze({ id: "probe", title: "Live 11-check probe" }),
  Object.freeze({ id: "call", title: "Test-call bridge" }),
  Object.freeze({ id: "pin", title: "Pin signed receipt" }),
]);

/**
 * Where one peer stands on the journey, from what this session and ledger know about it.
 *
 * :param facts: {listed, name, passport, call, receipt, continuity}: the directory's size,
 *   the peer's name, its passport from this session's probe, the last bridge test call
 *   ({name, ok}), the ledger's latest receipt payload for it and the pin's keyContinuity.
 * :return: The four steps with {id, n, title, status, note}. status is done, current,
 *   todo, failed (the probe could not read the site, or the pinned key no longer holds)
 *   or skipped (nothing to call).
 */
export function journeySteps({ listed, name, passport, call, receipt, continuity } = {}) {
  const bridge = passport?.bridge?.status === "connected" ? passport.bridge : null;
  const reads = bridge ? bridge.actions.filter((a) => a.effect === "read").length : 0;
  const state = {
    select: name ? ["done", `${name} · ${listed} listed`] : ["todo", `${listed} listed`],
    probe: !passport ? ["todo", "Not probed yet"]
      : passport.ok ? ["done", `${passport.score}/100 ${passport.tierLabel}`]
        : ["failed", passport.tierLabel || "Probe failed"],
    call: call?.ok ? ["done", `${call.name} answered`]
      : passport?.ok && !reads ? ["skipped", "No shared read to call"]
        : ["todo", reads ? `${reads} shared read${reads === 1 ? "" : "s"} ready` : "Needs a probe"],
    pin: receipt?.kind !== "pin" ? ["todo", receipt?.kind === "revoke" ? "Pin revoked" : "Not pinned"]
      : continuity?.blocks ? ["failed", continuity.status === "key-changed" ? "Publisher key changed" : "Pinned key not proven"]
        : ["done", `Receipt #${receipt.seq} in your ledger`],
  };
  // The first step still to do is the current one; a failed probe holds the journey there.
  let held = false;
  return STEPS.map((step, i) => {
    let [status, note] = state[step.id];
    if (!held && (status === "todo" || status === "failed")) {
      held = true;
      if (status === "todo") status = "current";
    }
    return { ...step, n: i + 1, status, note };
  });
}
