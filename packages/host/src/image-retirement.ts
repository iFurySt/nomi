import { readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  replacedImages,
  removedNoteTrees,
  type CanvasAsset,
  type CanvasDocument,
  type TrashedNotes,
  type TrashItem,
} from "../../core/src/canvas/index";
import {
  packageFile,
  packageHash,
  type PackageTree,
  type planPackages,
} from "./nomi-package";
import { directory } from "./document-files";

const limit = 32 * 1024 * 1024;
async function json(root: string, path: string) {
  return JSON.parse((await packageFile(root, path, limit)).toString());
}

// Only collect explicit image replacements. Trash can hold the last live
// reference even when the active document no longer lists that asset.
export async function retiringImages(
  root: string,
  key: string,
  before: CanvasDocument,
  after: CanvasDocument,
) {
  const candidates = replacedImages(before, after);
  if (!candidates.length) return [];
  const folder = "workspaces/" + key + ".trash";
  const protectedIds = new Set(
    removedNoteTrees(before, after).flatMap((entry) =>
      entry.assets.map((a) => a.id),
    ),
  );
  try {
    let items: TrashItem[] = [];
    try {
      items = await json(root, folder + "/index.json");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    for (const item of items) {
      const entry: TrashedNotes = await json(
        root,
        folder + "/" + packageHash(item.id) + "/entry.json",
      );
      for (const asset of entry.assets) protectedIds.add(asset.id);
    }
    return candidates.filter((a) => !protectedIds.has(a.id));
  } catch {
    return [];
  }
}

async function removeMatching(root: string, path: string, asset: CanvasAsset) {
  const bytes = await packageFile(root, path, asset.bytes);
  if (bytes.length === asset.bytes && packageHash(bytes) === asset.sha256)
    await unlink(join(root, path));
}

// Run only after the journal has committed. A failed cleanup may leave an
// orphan, but must never cause the editor to retry an already committed save.
export async function releaseImages(
  root: string,
  folder: string,
  key: string,
  assets: CanvasAsset[],
  originals: Record<string, CanvasAsset>,
  tree: PackageTree,
  plan: ReturnType<typeof planPackages>,
) {
  const protectedHashes = new Set(
    Object.values(originals).map((a) => a.sha256),
  );
  for (const entry of tree.entries) {
    const next = plan.get(entry.manifest.packageId);
    if (!next) continue;
    for (const asset of assets) {
      const path = entry.manifest.assetPaths[asset.id];
      if (
        !path ||
        next.files.has(path) ||
        !entry.files.has(path) ||
        !["jpg", "png", "webp", "gif", "heic", "heif"].some(
          (ext) => path === "assets/" + asset.sha256 + "." + ext,
        )
      )
        continue;
      await removeMatching(
        root,
        folder + "/" + next.path + "/" + path,
        asset,
      ).catch(() => {});
    }
  }
  // Digest files are shared across all workspaces and recovery drafts.
  await directory(join(root, ".nomi-history"));
  for (const file of await readdir(join(root, ".nomi-history"))) {
    if (!/^draft-[a-f0-9-]+\.nomi\.json$/.test(file)) continue;
    const draft: { document: CanvasDocument } = await json(
      root,
      ".nomi-history/" + file,
    );
    for (const a of draft.document.assets) protectedHashes.add(a.sha256);
  }
  for (const file of await readdir(join(root, "workspaces"))) {
    if (file === key || !/^[a-f0-9]{64}\.nomi\.json$/.test(file)) continue;
    const other: { originals: Record<string, CanvasAsset> } = await json(
      root,
      "workspaces/" + file,
    );
    for (const a of Object.values(other.originals))
      protectedHashes.add(a.sha256);
  }
  for (const asset of assets)
    if (!protectedHashes.has(asset.sha256))
      await removeMatching(root, "assets/" + asset.sha256, asset).catch(
        () => {},
      );
}
