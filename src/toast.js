const card = document.querySelector(".toast");
atlas.on("toast", ({ prompt, q, here, name, provisional, xp }) => {
  if (xp) {
    document.querySelector("#open b").textContent = "XP WARNING  •  " + xp.zone;
    document.querySelector("#open strong").textContent =
      xp.direction === "underleveled"
        ? "Underleveled · Reduced XP"
        : "Overleveled · Reduced XP";
    document.querySelector("#open span").textContent =
      `Your level ${xp.level}  ·  Zone level ${xp.areaLevel}`;
    document.querySelector("#open small").textContent =
      `Recommended zone levels ${xp.min}–${xp.max}`;
    card.classList.add("xp-warning", "entering");
    return;
  }
  card.classList.add(here ? "arrival" : prompt ? "prompt" : "missed");
  if (q?.marker) {
    const img = document.querySelector("#marker");
    img.src = "../public/markers/" + q.marker.file;
    img.hidden = false;
  }
  document.querySelector("#open b").textContent = prompt
    ? "NEW SESSION"
    : here
      ? "IN THIS ZONE  •  " + q.zone
      : "CHECK REWARD  •  " + (provisional ? "Likely " : "") + name;
  document.querySelector("#open strong").textContent = prompt
    ? "Choose your character"
    : q.name;
  document.querySelector("#open span").textContent = prompt
    ? "New events are waiting for a profile."
    : (here ? "" : q.zone + "  •  ") + q.reward.replace(/\bLevel \d+ /g, "");
  if (here)
    document.querySelector("#open small").textContent =
      "View zone objectives →";
  card.classList.add("entering");
});
atlas.on("leave", () => {
  card.classList.add("leaving");
});
card.addEventListener("animationend", (event) => {
  if (event.animationName === "slide-away") window.close();
});
document.querySelector("#open").onclick = () => atlas.run("open");
document.querySelector("#close").onclick = () => atlas.run("hide");
