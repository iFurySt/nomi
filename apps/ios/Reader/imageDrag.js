// Match the desktop editor's depth-first list traversal, excluding lists
// inside quotes, tables and other blocks that do not expose list drop targets.
export function listItems(article) {
  return Array.from(article.querySelectorAll("li[data-start]")).filter((li) => {
    let parent = li.parentElement;
    while (parent?.matches("ul,ol") && parent.parentElement?.matches("li"))
      parent = parent.parentElement.parentElement;
    return parent?.matches("ul,ol") && parent.parentElement === article;
  });
}

function listTarget(row, model, x, y) {
  if (!row.node.matches("article") || !model[row.first]?.editable) return;
  const items = listItems(row.node);
  for (let i = items.length - 1; i >= 0; --i) {
    const li = items[i];
    const box = li.getBoundingClientRect();
    const bottom =
      li.querySelector(":scope > :is(ul,ol)")?.getBoundingClientRect().top ??
      box.bottom;
    if (
      x < box.left ||
      x > box.right ||
      y < Math.max(box.top, bottom - 24) ||
      y > bottom + 14
    )
      continue;
    return {
      li,
      box,
      bottom,
      anchor: {
        block: model[row.first].blockID ?? model[row.first].key,
        item: i + 1,
      },
    };
  }
}

// A drag stays local to the rendered block list. No file URLs enter the native bridge.
export function imageDrag(page, sections, move) {
  let drag;
  let lifted;
  function clear() {
    lifted?.classList.remove("image-lifted");
    lifted = null;
    drag?.source.classList.remove("dragging");
    drag?.highlight?.classList.remove("image-drop-item");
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
    const from = model.findIndex(
      (item) =>
        item.key === source.querySelector("[data-photo]")?.dataset.photo,
    );
    const placed = new Set(
      Array.from(
        page.querySelectorAll(".list-image-slot [data-photo]"),
        (el) => el.dataset.photo,
      ),
    );
    const skipPlaced = () => {
      while (count < model.length && placed.has(model[count].key)) count++;
    };
    skipPlaced();
    for (const node of page.querySelectorAll(
      ":scope > :is(article, aside, .note-collection):not(.note-fields)",
    )) {
      if (count === model.length) break;
      const photos = node.classList.contains("image-line")
        ? [...node.querySelectorAll(":scope > .manuscript-image")]
        : [];

      rows.push({ node, photos, first: count });
      count += photos.length || 1;
      skipPlaced();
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
    drag.highlight?.classList.remove("image-drop-item");
    const nested =
      model[from].image.allowsLayout &&
      rows
        .map(
          (r, i) =>
            y >= boxes[i].top &&
            y <= boxes[i].bottom + 14 &&
            listTarget(r, model, x, y),
        )
        .find(Boolean);
    ghost.style.left = x + "px";
    ghost.style.top = y + "px";
    if (nested) {
      const { li, box, bottom, anchor } = nested;
      const owner = model.findIndex(
        (section) => (section.blockID ?? section.key) === anchor.block,
      );
      if (drop) {
        clear();
        move(model[from].key, owner + Number(from > owner), null, anchor);
        return;
      }
      drag.highlight = li;
      li.classList.add("image-drop-item");
      line.hidden = false;
      line.style.left = box.left + "px";
      line.style.width = box.width + "px";
      line.style.top = bottom - 1 + "px";
      line.style.height = "2px";
      return;
    }
    const grouped =
      source.parentElement.querySelectorAll(":scope > .manuscript-image")
        .length > 1;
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
    const overSource = contains(source.getBoundingClientRect(), x, y);
    const changed = join
      ? join.key !== model[from].key && (!sameLine || index !== from)
      : !overSource &&
        (index !== from || grouped || !!model[from].image.imageListItem);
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
