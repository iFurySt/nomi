// A drag stays local to the rendered block list. No file URLs enter the native bridge.
export function imageDrag(page, sections, move) {
  let drag;
  let lifted;
  function clear() {
    lifted?.classList.remove("image-lifted");
    lifted = null;
    drag?.source.classList.remove("dragging");
    drag?.ghost.remove();
    drag?.line.remove();
    drag = null;
  }
  function hit(x, y) {
    const image = document
      .elementFromPoint(x, y)
      ?.closest(".manuscript-image img");
    if (!image?.naturalWidth) return null;
    const source = image.closest(".manuscript-image");
    const model = sections();
    // Each visual row covers a range in the flat, persisted block order.
    const rows = [];
    let count = 0;
    let from = -1;
    for (const node of page.querySelectorAll(
      ":scope > :is(article, aside, .note-collection):not(.note-fields)",
    )) {
      if (count === model.length) break;
      const photos = node.classList.contains("image-line")
        ? [...node.querySelectorAll(":scope > .manuscript-image")]
        : [];
      const offset = photos.indexOf(source);
      if (offset >= 0) from = count + offset;
      rows.push({ node, photos, first: count });
      count += photos.length || 1;
    }
    if (!model[from]?.image || count !== model.length) return null;
    return { source, image, model, rows, from };
  }
  function lift(x, y) {
    clear();
    lifted = hit(x, y)?.image;
    lifted?.classList.add("image-lifted");
  }
  function start(x, y) {
    clear();
    const target = hit(x, y);
    if (!target) return false;
    const frame = target.image.closest(".photo-frame");
    const cropped = frame.hasAttribute("data-cropped");
    const ghost = cropped ? document.createElement("div") : target.image.cloneNode();
    if (cropped) {
      const box = frame.getBoundingClientRect();
      const scale = Math.min(1, innerWidth * 0.4 / box.width, 150 / box.width, 170 / box.height);
      ghost.style.width = box.width * scale + "px";
      ghost.style.height = box.height * scale + "px";
      ghost.style.overflow = "hidden";
      ghost.append(target.image.cloneNode());
    }
    ghost.removeAttribute("width");
    ghost.removeAttribute("height");
    ghost.setAttribute("aria-hidden", "true");
    ghost.className = "image-drag-preview";
    const line = document.createElement("div");
    line.className = "image-drop-line";
    document.body.append(ghost, line);
    target.source.classList.add("dragging");
    drag = { ...target, ghost, line };
    return true;
  }
  function update(x, y, drop) {
    if (!drag || sections() !== drag.model || !drag.source.isConnected)
      return clear();
    const { from, rows, model, ghost, line, source } = drag;
    const boxes = rows.map(({ node }) => node.getBoundingClientRect());
    const rowIndex = boxes.findIndex((box) => box.top < y && y < box.bottom);
    const row = rows[rowIndex];
    const grouped = source.parentElement.childElementCount > 1;
    const sameLine = row?.node === source.parentElement;
    const join =
      row &&
      model[from].image.allowsLayout &&
      (sameLine || row.photos.length < 10)
        ? sideTarget(row, x, y, model)
        : null;
    const slot = boxes.findIndex((box) => y < box.top + box.height / 2);
    const next = slot < 0 ? boxes.length : slot;
    const boundary = join ? join.slot : (rows[next]?.first ?? model.length);
    const index = boundary > from ? boundary - 1 : boundary;
    const overSource =
      sameLine && contains(source.getBoundingClientRect(), x, y);
    const changed = join
      ? join.key !== model[from].key && (!sameLine || index !== from)
      : !overSource && (index !== from || grouped);
    if (drop) {
      clear();
      if (changed) move(model[from].key, index, join?.key);
      return;
    }
    line.hidden = !changed;
    if (join) {
      line.style.left = join.edge - 1.5 + "px";
      line.style.top = join.box.top + "px";
      line.style.height = join.box.height + "px";
      line.style.width = "3px";
    } else {
      const before = boxes[next - 1]?.bottom;
      const after = boxes[next]?.top;
      const top =
        before == null ? after : after == null ? before : (before + after) / 2;
      line.style.left = boxes[0].left + "px";
      line.style.width = boxes[0].width + "px";
      line.style.top = top - 1.5 + "px";
      line.style.height = "3px";
    }
    ghost.style.left = x + "px";
    ghost.style.top = y + "px";
  }
  return { clear, lift, start, update };
}

function contains(box, x, y) {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

// Match desktop's outer 32% zones. In the gap prefer the closest photo.
function sideTarget(row, x, y, model) {
  let best;
  for (const [offset, item] of row.photos.entries()) {
    const photo = item.querySelector("img");
    const index = row.first + offset;
    if (!photo?.naturalWidth || !model[index].image?.allowsLayout) continue;
    const box = photo.closest(".photo-frame").getBoundingClientRect();
    if (y <= box.top || y >= box.bottom) continue;
    const right = x > box.left + box.width / 2;
    const edge = right ? box.right : box.left;
    const distance = Math.abs(x - edge);
    if (distance > box.width * 0.32 && x >= box.left && x <= box.right)
      return null;
    if (x < box.left - 24 || x > box.right + 24 || distance >= best?.distance)
      continue;
    best = {
      key: model[index].key,
      slot: index + Number(right),
      box,
      edge: edge + (right ? 3 : -3),
      distance,
    };
  }
  return best;
}
