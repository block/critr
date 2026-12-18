import fs from 'node:fs/promises';
import path from 'node:path';
import { slugify } from '../../src/lib/exportPath.ts';
import type { Board, Item, Segment } from '../../src/model.ts';
import { cropImageRegion, extractVideoFrame } from '../media.ts';

async function copyReferences(board: Board, workspaceMediaDir: string, refsDir: string) {
  const copiedRefMap = new Map<string, string>();

  // Copy source assets into refs/
  for (const item of board.items || []) {
    const src = path.join(workspaceMediaDir, item.filename);
    const dst = path.join(refsDir, item.filename);
    await fs.copyFile(src, dst);
    copiedRefMap.set(item.id, `refs/${item.filename}`);
    if (item.poster) {
      const pSrc = path.join(workspaceMediaDir, item.poster);
      const pDst = path.join(refsDir, item.poster);
      await fs.copyFile(pSrc, pDst).catch(() => {});
    }
  }
  return copiedRefMap;
}

function indexFrames(segments: Segment[]) {
  // Legacy recordings can share segment IDs and overwrite each other's cached frame.
  const frameOwners = new Map<string, Segment | null>();
  for (const seg of segments) {
    if (!seg.keyframeFile) continue;
    const file = path.basename(seg.keyframeFile);
    const owner = frameOwners.get(file);
    if (owner === undefined) frameOwners.set(file, seg);
    else if (owner && (owner.itemId !== seg.itemId || owner.mediaTime !== seg.mediaTime)) {
      frameOwners.set(file, null);
    }
  }
  return frameOwners;
}

async function generateArtifacts(
  segments: Segment[],
  itemById: Map<string, Item>,
  workspaceMediaDir: string,
  refsDir: string
) {
  const frameOwners = indexFrames(segments);
  const segmentArtifacts = new Map<Segment, string>();
  let calloutIndex = 0;

  for (const seg of segments) {
    const item = seg.itemId ? itemById.get(seg.itemId) : null;
    if (!item) continue;
    const srcPath = path.join(workspaceMediaDir, item.filename);

    if (seg.box && item.kind === 'image') {
      calloutIndex += 1;
      const cropName = `callout-${String(calloutIndex).padStart(2, '0')}-${slugify(item.title)}.png`;
      const ok = await cropImageRegion(srcPath, seg.box, path.join(refsDir, cropName));
      if (ok) segmentArtifacts.set(seg, `refs/${cropName}`);
    } else if (typeof seg.mediaTime === 'number' && item.kind === 'video') {
      calloutIndex += 1;
      const frameName = `keyframe-${String(calloutIndex).padStart(2, '0')}-${slugify(item.title)}-${seg.mediaTime.toFixed(1)}s.png`;
      const framePath = path.join(refsDir, frameName);
      const file = seg.keyframeFile && path.basename(seg.keyframeFile);
      const copied =
        file &&
        frameOwners.get(file) &&
        (await fs.copyFile(path.join(workspaceMediaDir, file), framePath).then(
          () => true,
          () => false
        ));
      const ok = copied || (await extractVideoFrame(srcPath, seg.mediaTime, framePath));
      if (ok) segmentArtifacts.set(seg, `refs/${frameName}`);
    }
  }
  return segmentArtifacts;
}

export type References = Awaited<ReturnType<typeof writeReferences>>;

export async function writeReferences(board: Board, workspaceMediaDir: string, exportRoot: string) {
  const refsDir = path.join(exportRoot, 'refs');
  await fs.mkdir(refsDir, { recursive: true });

  const itemById = new Map((board.items || []).map((it) => [it.id, it]));
  const copiedRefMap = await copyReferences(board, workspaceMediaDir, refsDir);
  // Generate cropped region PNGs and video keyframes for critique segments
  const segments = (board.critiques || []).flatMap((critique) => critique.segments || []);
  const segmentArtifacts = await generateArtifacts(segments, itemById, workspaceMediaDir, refsDir);
  return { board, itemById, copiedRefMap, segments, segmentArtifacts };
}
