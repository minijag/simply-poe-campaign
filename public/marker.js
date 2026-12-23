function markerLabel(marker) {
  switch (marker.match) {
    case "objective":
      return marker.objective + " · " + marker.area;
    case "related":
      return (
        "Related map objective · " + marker.objective + " · " + marker.area
      );
    case "category":
      return (
        "Shared PoE2 marker · " +
        marker.file
          .replace(/^WorldMapContent|\.webp$/g, "")
          .replace(/([a-z])([A-Z])/g, "$1 $2")
      );
    default:
      return "PoE2 question mark · No verified map marker for this quest";
  }
}

// Priority is independent of the character's current tracking state.
function priorityReason(q) {
  if (q.priority === "Unlock") return "Unlock";
  if (q.priority === "Permanent")
    return q.rewards.story ? "Story + permanent" : "Permanent";
  return q.priority === "Main Story" ? "Story" : "";
}
function actHeader(act, quests, confirmed, noun = "quests") {
  const important = quests.filter((q) => q.act === act && priorityReason(q));
  const count = important.filter(confirmed).length;
  const complete = count === important.length;
  return `<div class="act-header"><h3><button type="button" data-act="${act}">Act ${act}</button></h3><span class="${complete ? "complete" : ""}">${complete ? "✓ " : ""}${count} / ${important.length} important ${noun} confirmed</span></div>`;
}

// Keep manual toggles across normal log updates, with a separate temporary
// view for explicit act filters, cross-act searches and alert reviews.
const actPanels = {
  reset(act) {
    this.open = new Set([act]);
    this.temporary = null;
  },
  bind(container, filtered, act = 1) {
    if (!this.open) this.reset(act);
    if (!filtered) this.temporary = null;
    const expanded = filtered
      ? (this.temporary ??= new Set([1, 2, 3, 4, 5, 6]))
      : this.open;
    for (const header of container.querySelectorAll(".act-header")) {
      const button = header.querySelector("button");
      const n = Number(button.dataset.act);
      const update = () => {
        const show = expanded.has(n);
        button.setAttribute("aria-expanded", String(show));
        header.classList.toggle("closed", !show);
        for (
          let el = header.nextElementSibling;
          el && !el.matches(".act-header");
          el = el.nextElementSibling
        )
          el.hidden = !show;
      };
      header.onclick = () => {
        const y = header.getBoundingClientRect().top;
        if (expanded.has(n)) expanded.delete(n);
        else expanded.add(n);
        update();
        if (y <= 1) header.scrollIntoView({ block: "start" });
      };
      update();
    }
  },
};
