const $ = (s) => document.querySelector(s);
let data,
  filter = -1,
  lastName,
  lastAct,
  lastZone,
  wasComplete = false,
  reviewingAlert = false,
  openId = "";
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const current = () => data.profiles.find((p) => p.name === data.active);
const modal = $("dialog");
const state = (i, n) =>
  '<span class="s' +
  i +
  '"><i></i>' +
  esc(data.states[i]) +
  (n === undefined ? "" : " <b>" + n + "</b>") +
  "</span>";
function panel(title, html) {
  $("#heading").textContent = title;
  $("#panel").innerHTML = html;
  if (!modal.open) modal.showModal();
}
async function run(...args) {
  const result = await atlas.run(...args);
  if (result?.problem) {
    alert(result.problem);
    return false;
  }
  if (result) render(result);
  return true;
}
function review(zone = "") {
  modal.close();
  if (!current()) return profiles();
  reviewingAlert = true;
  $("#act").value = "";
  $("#scope").value = zone ? "important" : "review";
  $("#search").value = zone;
  filter = -1;
  openId = "";
  list();
  window.scrollTo(0, 0);
}
function profiles() {
  panel(
    "Active character",
    "<p>The companion checks named game events and recent reconnects. A zone match is provisional. Select a name to assign this session manually.</p>" +
      data.profiles
        .map(
          (p, i) =>
            '<button class="choice" data-idx="' +
            i +
            '">' +
            esc(p.name) +
            " <span>" +
            esc(p.className) +
            (p.level ? " · " + p.level : "") +
            (p.name === data.active ? " · Active" : "") +
            "</span></button>",
        )
        .join("") +
      '<form><input required maxlength="48" id="name" placeholder="New character name" value="' +
      esc(data.hint || "") +
      '"><button>Create & track</button></form>',
  );
  if (data.unassigned.length) {
    $("#panel").insertAdjacentHTML(
      "beforeend",
      "<p>Earlier sessions awaiting identification</p>" +
        data.unassigned
          .map(
            (item, i) =>
              "<p>" +
              esc(item.time) +
              " · " +
              esc(item.zone) +
              " · " +
              item.count +
              ' events</p><select aria-label="Assign past session" data-history="' +
              i +
              '"><option value="">Assign to character…</option>' +
              data.profiles
                .map((p) => "<option>" + esc(p.name) + "</option>")
                .join("") +
              "</select>",
          )
          .join(""),
    );
    for (const field of document.querySelectorAll("[data-history]"))
      field.onchange = async () => {
        if (
          field.value &&
          confirm("Save this earlier session to " + field.value + "?") &&
          (await run("assign", Number(field.dataset.history), field.value))
        )
          profiles();
      };
  }
  for (const b of document.querySelectorAll(".choice"))
    b.onclick = async () => {
      if (await run("select", data.profiles[b.dataset.idx].name)) modal.close();
    };
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    if (await run("select", $("#name").value.trim())) modal.close();
  };
}
function updateScanButton() {
  const button = $("#history");
  if (!button) return;
  button.disabled = data.scanning || !data.historyFile;
  button.textContent = data.scanning
    ? "Scanning all characters…"
    : "Scan Full Log for All Characters";
}
async function pickFolder() {
  if ((await run("chooseFolder")) && !data.needsLocation) modal.close();
}
function locateGame() {
  panel(
    "Find Path of Exile 2",
    '<p>We couldn’t find your game logs. Start Path of Exile 2 once, then select the game folder or its <b>logs</b> folder.</p><button id="pickGame" class="sync-primary">Choose game folder</button><p>You can also choose a folder later in Settings.</p>',
  );
  $("#pickGame").onclick = pickFolder;
}
function settings() {
  panel(
    "Settings",
    "<p>Live · Checked every second</p><code>" +
      esc(data.file || "No folder selected") +
      '</code><button id="pickGame">Choose game folder</button> <button id="browse">Choose log</button> <button id="folder">Open character files</button><hr><b>Character history</b><p>Reads the entire Client.txt file and merges progress for every character. Large files can take a while. Your manual confirmations are preserved.</p><code>' +
      esc(data.historyFile || "No folder selected") +
      '</code><button id="history" class="sync-primary"></button><hr><p>Minimize to keep monitoring. Closing the window quits the companion. On-screen reminders last 15 seconds. Use borderless windowed mode if your game hides them.</p><button id="quit">Quit companion</button><p>Log ownership and reward sources are estimates. Map progress, achievements and specific dialogue can confirm objectives automatically. Expand any row to see why or override a result. Location matches stay provisional until a named event or your confirmation.</p>',
  );
  updateScanButton();
  $("#history").insertAdjacentHTML(
    "afterend",
    '<button id="poeSettings">Path of Exile API</button>',
  );
  $("#poeSettings").onclick = () => officialSync();
  $("#history").onclick = scanHistory;
  $("#pickGame").onclick = pickFolder;
  $("#browse").onclick = async () => {
    await run("choose");
    modal.close();
  };
  for (const id of ["folder", "quit"])
    $("#" + id).onclick = () => atlas.run(id);
}
function scrollToCurrentZone() {
  const zone = $('#rows .zone-group[aria-current="location"]');
  if (!zone || zone.hidden) return;
  zone.scrollIntoView({
    block: "center",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
}
function render(snapshot) {
  const prompt = snapshot.needsLocation && !data?.needsLocation;
  data = snapshot;
  if (prompt && !modal.open) locateGame();
  if (!data.needsLocation && $("#pickGame") && !$("#browse")) modal.close();
  updateScanButton();
  $("#sync").disabled = !current() || data.provisional || data.scanning;

  const p = current();
  const status = $("#syncStatus");
  status.hidden = !p?.sync || data.provisional;
  if (!status.hidden) {
    const n = syncIds(p.sync).length;
    status.textContent =
      "✓ Last sync · " +
      p.sync.source +
      " · " +
      syncTime(p.sync) +
      " · " +
      n +
      (n === 1 ? " reward matched" : " rewards matched") +
      "  ›";
    status.title = "View the last successful sync for " + p.name;
  }
  const arrived = p?.zone && p.zone !== lastZone && lastName === data.active;
  const completed = Boolean(p?.campaign);
  const showSummary = completed && (!wasComplete || lastName !== data.active);
  wasComplete = completed;
  $("#campaign").hidden = !completed;

  lastZone = p?.zone;
  if (
    lastName !== data.active ||
    showSummary ||
    (p && p.currentAct !== lastAct && !completed) ||
    (arrived && reviewingAlert)
  ) {
    reviewingAlert = false;
    lastAct = p?.currentAct;
    actPanels.reset(lastAct || 1);
    lastName = data.active;
    filter = -1;
    openId = "";
    $("#act").value = "";
    $("#search").value = "";
    $("#scope").value = completed ? "outstanding" : "all";
  }
  $("#sound").textContent = data.enabled ? "Alerts on" : "Alerts muted";
  $("#sound").className = data.enabled ? "gold" : "";
  $("#profile").textContent = p?.name || "Choose character";
  $("#xpRange").hidden = !p?.xpRange;
  $("#xpRange b").textContent = p?.xpRange
    ? `${p.xpRange.min}–${p.xpRange.max}`
    : "";
  $("#detail").textContent = p
    ? [
        p.className,
        p.level ? "Level " + p.level : "",
        p.points + " passive points logged",
        p.zone || (completed ? "" : "Waiting for a campaign zone"),
      ]
        .filter(Boolean)
        .join("    ·    ")
    : data.pending + " events waiting for a profile";
  if (arrived) {
    actPanels.open.add(p.currentAct);
    actPanels.temporary?.add(p.currentAct);
  }
  list();
  if (showSummary) window.scrollTo(0, 0);
  else if (arrived && $("#scope").value !== "outstanding")
    scrollToCurrentZone();
}
$("#toggle-rewards").onclick = () => {
  reviewingAlert = false;
  filter = -1;
  openId = "";
  $("#search").value = $("#act").value = "";
  $("#scope").value =
    $("#scope").value === "outstanding" ? "all" : "outstanding";
  actPanels.reset(current().currentAct);
  list();
};
function withoutLevels(text) {
  return text.replace(/\bLevel \d+ /g, "").replace(/\ba Uncut/g, "an Uncut");
}
function list() {
  const p = current(),
    rows = $("#rows");
  const outstanding = $("#scope").value === "outstanding";
  const toggle = $("#toggle-rewards");
  toggle.disabled = !p;
  toggle.setAttribute("aria-pressed", String(outstanding));
  toggle.textContent =
    "Outstanding Rewards" + (p ? " (" + p.outstanding.length + ")" : "");
  toggle.title = outstanding
    ? "Show all objectives"
    : "Show unresolved permanent rewards and unlocks across all acts";
  $("#stats").hidden = outstanding;
  if (p?.campaign) {
    const { time, level, source } = p.campaign;
    $("#finish").textContent = [
      time?.slice(0, 10).replaceAll("/", "-"),
      level && "Level " + level,
    ]
      .filter(Boolean)
      .join(" · ");
    $("#finish").title = [time, source].filter(Boolean).join(" · ");
    const remaining = data.quests.filter((q) => p.outstanding.includes(q.id));
    const permanent = remaining.filter(
      (q) => q.priority === "Permanent",
    ).length;
    const unlocks = remaining.length - permanent;
    $("#remaining").textContent = remaining.length
      ? `${permanent} permanent reward${permanent === 1 ? "" : "s"} and ${unlocks} unlock${unlocks === 1 ? "" : "s"} to check. Some pickups may be missing from the log.`
      : "All permanent rewards and unlocks accounted for.";
  }
  $("#stats").innerHTML = "";
  $("#warning").innerHTML = "";
  rows.innerHTML = "";
  if (data.error)
    $("#warning").innerHTML =
      '<button data-do="settings">Waiting for LatestClient.txt. Start POE2 or choose the log in Settings →</button>';
  if (!p) {
    $("#warning").innerHTML +=
      '<button data-do="profile">Detecting automatically · Choose manually →</button>';
    return;
  }
  if (data.provisional)
    $("#warning").innerHTML +=
      '<button data-do="profile">Likely ' +
      esc(p.name) +
      " based on location. Tracking separately until identified. Choose manually →</button>";
  const reviewable = (q) =>
    p.assessments[q.id].review &&
    p.notified.includes(q.id) &&
    !p.dismissed.includes(q.id) &&
    q.zone !== p.zone;
  if ($("#scope").value === "checks") {
    $("#warning").innerHTML +=
      '<p class="review-help">Check these rewards in game. A boss kill or completed trial may leave an item to use or a bonus to claim.</p>';
  }
  const flagged = data.quests.filter(reviewable);
  if (
    flagged.length &&
    !["review", "checks", "outstanding"].includes($("#scope").value)
  ) {
    const top = flagged.sort(
      (a, b) => p.notified.indexOf(b.id) - p.notified.indexOf(a.id),
    )[0];
    $("#warning").innerHTML +=
      '<button data-do="review">Check ' +
      esc(top.name) +
      " in " +
      esc(top.zone) +
      " · " +
      esc(withoutLevels(top.reward)) +
      (flagged.length > 1 ? " · +" + (flagged.length - 1) + " more" : "") +
      " →</button>";
  }
  const query = $("#search").value.toLowerCase().replaceAll("'", "’");
  const visible = data.quests
    .map((q, i) => ({
      ...q,
      index: i,
      s: p.statuses[i],
      areaLevel: p.areaLevels?.[q.zone]?.areaLevel ?? q.baseLevel,
    }))
    .filter(
      (q) =>
        (!$("#act").value || q.act === Number($("#act").value)) &&
        ($("#scope").value === "all" ||
          (outstanding && p.outstanding.includes(q.id)) ||
          ($("#scope").value === "important" && priorityReason(q)) ||
          ($("#scope").value === "unlock" && q.priority === "Unlock") ||
          ($("#scope").value === "optional" && !priorityReason(q)) ||
          ($("#scope").value === "story" && q.rewards.story) ||
          ($("#scope").value === "checks" && p.assessments[q.id].review) ||
          ($("#scope").value === "review"
            ? reviewable(q)
            : $("#scope").value === "permanent" &&
              q.priority === "Permanent")) &&
        [
          q.name,
          q.zone,
          q.alternateZone,
          q.reward,
          q.questName,
          q.guide,
          ...(q.leagueRecruits ?? []),
        ]
          .join(" ")
          .toLowerCase()
          .replaceAll("'", "’")
          .includes(query),
    );
  $("#stats").innerHTML = data.states
    .map(
      (_, i) =>
        '<button data-filter="' +
        i +
        '" class="' +
        (filter === i ? "active" : "") +
        '">' +
        state(i, visible.filter((q) => q.s === i).length) +
        "</button>",
    )
    .join("");
  const selected = visible
    .filter((q) => filter === -1 || q.s === filter)
    .sort(
      (a, b) => a.act - b.act || a.areaLevel - b.areaLevel || a.index - b.index,
    );
  const groups = Array.from(Map.groupBy(selected, (q) => q.zone).values());
  rows.innerHTML =
    groups
      .map((group, i) => {
        const first = group[0],
          here =
            first.zone === p.zone ||
            (p.zone && group.some((q) => q.alternateZone === p.zone));
        const header =
          groups[i - 1]?.[0].act === first.act
            ? ""
            : actHeader(
                first.act,
                data.quests,
                (item) => p.assessments[item.id].state === 0,
                "objectives",
              );
        return (
          header +
          `<section class="zone-group"${here ? ' aria-current="location"' : ""} aria-label="${esc(first.zone)}">` +
          group
            .map((q) => {
              const evidence = p.assessments[q.id];
              const explain =
                evidence.reason ||
                (q.s === 3
                  ? "You passed this area or a campaign milestone without a matching reward signal."
                  : p.visited.includes(q.zone)
                    ? "Area visited. No interaction with this objective was recorded."
                    : "No matching progress in this profile.");
              const sub =
                q.s === 0
                  ? evidence.manual
                    ? "Confirmed by you"
                    : evidence.imported
                      ? "Verified via " + evidence.imported
                      : "Verified from log"
                  : q.completionOf
                    ? "Updated map label"
                    : "";
              const reason = priorityReason(q);
              const marked = Boolean(reason);
              return `<article data-id="${q.id}" class="${marked ? "important" : "optional"}"><button class="row" data-action="details" aria-expanded="${openId === q.id}">
 <img class="marker" src="../public/markers/${q.marker.file}" alt="" title="${esc(markerLabel(q.marker))}">
 <div><b>${esc(q.name)}</b><small><span class="zone-name">${esc(first.zone)}</span>${here ? ' <span class="here">Here</span>' : ""}${sub ? " · " + esc(sub) : ""}</small></div>
 <div class="reward">${marked ? '<span class="priority">Important · ' + (q.prerequisite ? "Unlock step" : reason) + "</span>" : '<span class="optional-label">' + esc(q.league ? "League Quest" : q.priority) + "</span>"}${esc(withoutLevels(q.reward))}</div>${state(q.s)}<span>${openId === q.id ? "−" : "+"}</span></button>
 ${
   openId === q.id
     ? `<div class="expanded">${q.questName && q.questName !== q.name ? '<p class="gold">Quest · ' + esc(q.questName) + "</p>" : ""}${q.league ? '<p class="method">Available in ' + esc(q.league) + "</p>" : ""}<p>${esc(withoutLevels(q.guide))}</p>
 ${q.leagueRecruits?.length ? '<p class="method">League recruits · ' + esc(q.leagueRecruits.join(", ")) + "</p>" : ""}
 <p class="gold">${esc(explain)}</p>
 ${evidence.details.map((line) => "<p>" + esc(line) + "</p>").join("")}
 <p class="method">${esc(q.method)}</p>
 ${p.overrides?.includes(q.completionOf ?? q.id) ? '<button data-action="restore">Restore automatic result</button>' : ""}
 <button data-action="${q.s === 0 ? "undo" : "confirm"}">${q.s === 0 ? "Undo confirmation" : "Confirm objective"}</button>
 ${p.notified.includes(q.id) && evidence.review ? '<button data-action="' + (p.dismissed.includes(q.id) ? "reopen" : "dismiss") + '">' + (p.dismissed.includes(q.id) ? "Restore reminder" : "Dismiss until revisit") + "</button>" : ""}</div>`
     : ""
 }</article>`;
            })
            .join("") +
          "</section>"
        );
      })
      .join("") ||
    '<p class="empty">' +
      (outstanding && !p.outstanding.length
        ? "No outstanding rewards."
        : $("#scope").value === "review" && !flagged.length
          ? "No outstanding alerts."
          : $("#scope").value === "checks"
            ? "No outstanding reward checks match these filters."
            : "No matching objectives.") +
      ' <button data-action="reset">Show all objectives</button></p>';
  if (outstanding) {
    for (const header of rows.querySelectorAll(".act-header")) {
      const act = Number(header.querySelector("button").dataset.act);
      const count = selected.filter((q) => q.act === act).length;
      header.querySelector("span").textContent = count + " to check";
    }
  }
  actPanels.bind(
    rows,
    $("#act").value ||
      query ||
      filter !== -1 ||
      ["review", "checks", "outstanding"].includes($("#scope").value),
  );
}
$("#rows").onclick = (e) => {
  const a = e.target.closest("[data-action]")?.dataset.action,
    id = e.target.closest("article")?.dataset.id;
  if (a === "reset") {
    reviewingAlert = false;
    filter = -1;
    $("#act").value = "";
    $("#scope").value = "all";
    $("#search").value = "";
    list();
  } else if (a === "details") {
    openId = openId === id ? "" : id;
    list();
  } else if (a && id) {
    if (
      data.provisional &&
      !confirm(
        "Assign this session to " + data.active + " and save this change?",
      )
    )
      return;
    run("edit", data.active, id, a);
  }
};
$("#stats").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) {
    reviewingAlert = false;
    const n = Number(b.dataset.filter);
    filter = n === filter ? -1 : n;
    list();
  }
};
$("#warning").onclick = (e) =>
  ({ settings, review, profile: profiles })[e.target.dataset.do]?.();
$("#close").onclick = () => modal.close();
$("#profile").onclick = profiles;
async function scanHistory() {
  $("#history").disabled = true;
  $("#history").textContent = "Analyzing…";
  try {
    if (!(await run("history"))) return;
    const h = data.history;
    if (!modal.open || $("#history"))
      panel(
        "History analyzed",
        "<p>" +
          esc(h.start) +
          " – " +
          esc(h.end) +
          "</p><p>" +
          (h.names.length
            ? "Merged progress for " + h.names.map(esc).join(", ") + "."
            : "No characters could be identified.") +
          "</p><p>" +
          h.unassigned +
          " passive point grants left unassigned. Your manual confirmations are unchanged.</p>",
      );
  } finally {
    updateScanButton();
  }
}
$("#settings").onclick = settings;
const syncTime = (s) =>
  new Date(s.time).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
const syncIds = (s) => s.snapshotIds ?? Object.keys(s.matched);
$("#syncStatus").onclick = () => showSync(current());
function showSync(p, live = false, remaining = p.outstanding.length) {
  const s = p.sync,
    ids = syncIds(s),
    added = s.newIds || [];
  const matches = data.quests.filter((q) => ids.includes(q.id));
  const indirect = data.quests.filter(
    (q) => added.includes(q.id) && !ids.includes(q.id),
  );
  const rows = (items) =>
    items
      .map(
        (q) =>
          `<li><b>${esc(q.name)}</b>${added.includes(q.id) ? " <small>NEW</small>" : ""}<span>${esc(q.zone)}</span></li>`,
      )
      .join("");
  const summary = added.length
    ? added.length + " newly verified"
    : s.newIds
      ? "No new objectives verified"
      : "Saved reward matches";
  panel(
    live ? "Character synced" : "Last successful sync",
    `
   <p class="sync-ok">✓ ${esc(s.source)} · ${esc(syncTime(s))}</p>
   <p>${esc(p.name)} · Level ${s.level} · ${remaining} still to check</p>
   <strong>${summary}</strong>
   <p class="sync-help">Only matched rewards and their prerequisites count. Missing rewards stay unchanged.</p>
   ${indirect.length ? `<b>Verified through another reward</b><ul class="sync-result">${rows(indirect)}</ul>` : ""}
   <b>${ids.length} ${ids.length === 1 ? "reward" : "rewards"} matched in the build</b>
   <ul class="sync-result">${rows(matches)}</ul>
   <button id="syncSettings">Sync details</button>`,
  );
  $("#syncSettings").onclick = () => syncPanel(true);
}
async function officialSync(problem = "") {
  const p = current();
  const info = await atlas.run("poeInfo");
  if (!modal.open) return;
  panel(
    "Path of Exile API",
    `
    ${
      info.configured
        ? `<p>Authorize access to your characters in your browser. The companion checks the selected character’s passive rewards. Access lasts until the token expires or you quit.</p>
    <button class="sync-primary" id="poeLogin" ${!p || data.provisional || data.scanning ? "disabled" : ""}>Sync ${esc(p?.name || "character")} with Path of Exile</button>`
        : "<p>Direct sync needs a Simply Poe2 Campaign registration from Grinding Gear Games. Until then, use Sync Character for poe.ninja.</p>"
    }
    <p id="poeError" role="alert">${esc(problem)}</p>
    <details><summary>Developer registration</summary>
    <p>Use the public desktop client issued to Simply Poe2 Campaign with account:characters access and this exact callback.</p>
    <code>${esc(info.callback)}</code>
    <form id="poeConfig" class="sync-form">
      <label>Public client ID<input required name="clientId" autocomplete="off"></label>
      <label>Developer contact email<input required type="email" name="contact"></label>
      <button>Save registration</button>
    </form>
    <p>Never enter a client secret, session cookie or password here.</p></details>
    <p class="sync-help">Simply Poe2 Campaign is independent of Grinding Gear Games.</p>`,
  );
  $("#poeConfig").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const result = await atlas.run(
      "poeConfigure",
      Object.fromEntries(new FormData(form)),
    );
    if (!form.isConnected || !modal.open) return;
    if (result.problem) $("#poeError").textContent = result.problem;
    else officialSync();
  };
  if ($("#poeLogin")) $("#poeLogin").onclick = () => startSync(p, "ggg");
}
function syncPanel(edit = false, problem = "", previousUrl = "") {
  const p = current();
  if (!p || data.provisional) return;
  const saved = p.sync?.url;
  const name = esc(p.name);
  const previous = p.sync
    ? "Last sync " + esc(new Date(p.sync.time).toLocaleString())
    : "";
  panel(
    "Sync Character",
    `
    <p><strong>${name}</strong> · ${p.outstanding.length} to check<br>${previous}</p>
    <p>Check permanent rewards against your public poe.ninja build. You don’t need a ladder ranking.</p>
    <details id="ninjaGuide" ${!saved || problem ? "open" : ""}>
      <summary>How to set up poe.ninja</summary>
      <ol>
        <li><b>Sign in on poe.ninja.</b> Choose Log in and follow the Path of Exile authorization prompts in your browser.
          <button id="ninjaAccount" type="button">Open poe.ninja account ↗</button>
        </li>
        <li><b>Find your character.</b> In your account, select PoE 2 and the correct league. Refresh the character list if <b>${name}</b> is missing.</li>
        <li><b>Check profile visibility.</b> Sync needs a public profile. Anyone with the link can view your build. If you prefer to stay private, you can keep tracking with game logs alone.</li>
        <li><b>Copy the character link.</b> Open <b>${name}</b> and copy the address from your browser. It should end in <b>/character/${name}</b>. Paste it below and select <b>Sync with poe.ninja</b>.</li>
      </ol>
    </details>
    <form class="sync-form" id="profileForm">
      <label>Public poe.ninja character URL<input id="profileUrl" type="url" required autocomplete="off" placeholder="https://poe.ninja/poe2/profile/…/character/…" value="${esc(saved || previousUrl)}" ${saved ? "readonly" : ""}></label>
      <button class="sync-primary" id="connect">Sync with poe.ninja</button>
    </form>
    <p id="syncError" role="alert">${esc(problem)}</p>
    <p class="sync-help">We save this link for ${name} after the first successful sync. Paste only the public URL. Never enter passwords or cookies here.</p>
    <p class="sync-help"><b>Progress out of date?</b> Refresh ${name} on your poe.ninja account page, wait for the build to update, then sync again. Sync reads the latest published build and preserves manual decisions.</p>
    <details><summary>Import an existing character JSON</summary>
      <p>Use a character response from the official PoE2 API. PoB build codes and XML files are not supported.</p>
      <button id="importCharacter">Choose JSON file</button>
    </details>`,
  );
  $("#ninjaAccount").onclick = async () => {
    const result = await atlas.run("ninjaAccount");
    if (result?.problem && $("#syncError"))
      $("#syncError").textContent =
        "Open https://poe.ninja/account in your browser to continue.";
  };
  $("#profileForm").onsubmit = (e) => {
    e.preventDefault();
    startSync(p, "ninja", $("#profileUrl").value.trim());
  };
  $("#importCharacter").onclick = () =>
    startSync(p, "file", $("#profileUrl").value.trim());
  if (saved && !edit) startSync(p, "ninja", saved);
  else {
    modal.scrollTop = 0;
    $("#profileUrl").focus({ preventScroll: true });
  }
}
async function startSync(p, source, url = "") {
  const name = esc(p.name);
  panel(
    "Sync Character",
    `<p id="syncing">Checking ${name}… ${source === "ggg" ? "Approve character access in your browser if prompted." : source === "file" ? "Choose the character file." : "Fetching the public build from poe.ninja."}</p><button id="cancelSync">Cancel</button>`,
  );
  const waiting = $("#syncing");
  $("#cancelSync").onclick = () => modal.close();
  const cancel = () => atlas.run("cancelSync");
  modal.addEventListener("close", cancel, { once: true });
  const result = await atlas.run("sync", p.name, source, url);
  modal.removeEventListener("close", cancel);
  if (!modal.open || !waiting.isConnected) return;
  if (source === "ggg" && (result.cancelled || result.problem))
    return officialSync(result.problem);
  if (result.cancelled || result.problem)
    return syncPanel(true, result.problem, url);
  const r = result.report;
  showSync({ ...p, sync: r.sync }, true, r.before - r.verified.length);
}
$("#sync").onclick = () => syncPanel();
$("#sound").onclick = () => run("toggle");
for (let a = 1; a <= 6; a++) $("#act").add(new Option("Act " + a, a));
for (const el of document.querySelectorAll("select,input"))
  el.oninput = () => {
    reviewingAlert = false;
    filter = -1;
    list();
  };
atlas.on("update", render);
atlas.on("review", review);
run("snapshot");
