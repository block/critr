import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Board, Critique, MovedPin, MoveRequest, Segment } from '../src/model.ts';

export interface MoveStorage {
  root: string;
  boardDir(id: string): string;
  readBoard(id: string): Promise<Board>;
  writeBoard(board: Board): Promise<unknown>;
  queueBoardWrite<T>(id: string, write: () => Promise<T>): Promise<T>;
}
interface JournalEntry {
  source: Board;
  destination: Board;
  file: string;
  writing?: Promise<void> | null;
}

export function createPinMoves({
  root,
  boardDir,
  readBoard,
  writeBoard,
  queueBoardWrite
}: MoveStorage) {
  const journalDir = path.join(root, '.pin-moves');
  const pending = new Map<string, JournalEntry>();

  function finish(record: JournalEntry) {
    record.writing ||= (async () => {
      try {
        await writeBoard(record.destination);
        await writeBoard(record.source);
        await fs.rm(record.file);
        pending.delete(record.source.id);
        pending.delete(record.destination.id);
      } finally {
        record.writing = null;
      }
    })();
    return record.writing;
  }

  function recoverBoard(id: string) {
    const record = pending.get(id);
    return record && finish(record);
  }

  async function recover() {
    await fs.mkdir(journalDir, { recursive: true });
    for (const entry of await fs.readdir(journalDir)) {
      if (!entry.endsWith('.json')) continue;
      const file = path.join(journalDir, entry);
      const record = { ...JSON.parse(await fs.readFile(file, 'utf8')), file };
      await finish(record);
    }
  }

  function move(
    sourceId: string,
    { itemId, destinationId, operationId }: MoveRequest
  ): Promise<MovedPin | null> {
    const [first, second] = [sourceId, destinationId].sort();
    return queueBoardWrite(first, () =>
      queueBoardWrite(second, async () => {
        const source = await readBoard(sourceId);
        const previous = source.pinMoves?.[operationId];
        if (previous) {
          return previous.id === destinationId && previous.itemId === itemId ? previous : null;
        }
        const item = source.items.find((entry) => entry.id === itemId);
        if (!item) return null;
        const destination = await readBoard(destinationId);
        const from = path.join(boardDir(sourceId), 'media');
        const to = path.join(boardDir(destinationId), 'media');
        const copied: string[] = [];
        const copyMedia = async (file: string) => {
          const name = `${randomUUID()}${path.extname(file)}`;
          await fs.copyFile(path.join(from, path.basename(file)), path.join(to, name));
          copied.push(name);
          return name;
        };

        const file = path.join(journalDir, `${sourceId}-${operationId}.json`);
        const temporary = `${file}.${randomUUID()}.tmp`;
        let moved: MovedPin;
        let record: Omit<JournalEntry, 'file'>;
        try {
          await fs.mkdir(to, { recursive: true });
          const pin = {
            ...item,
            id: destination.items.some((entry) => entry.id === itemId)
              ? `item_${randomUUID()}`
              : itemId,
            filename: await copyMedia(item.filename),
            poster: item.poster ? await copyMedia(item.poster) : item.poster
          };
          const frames = source.critiques.flatMap((critique) => critique.segments);
          const linked: Critique[] = [];
          const remaining: Critique[] = [];
          for (const critique of source.critiques) {
            const keep: Segment[] = [];
            const transfer: Segment[] = [];
            for (const segment of critique.segments) {
              if (segment.itemId !== itemId) {
                keep.push(segment);
                continue;
              }
              let keyframeFile: string | undefined;
              // Legacy segments may share a cache filename for different frames.
              const uniqueFrame =
                segment.keyframeFile &&
                !frames.some(
                  (other) =>
                    other.keyframeFile === segment.keyframeFile &&
                    (other.itemId !== segment.itemId || other.mediaTime !== segment.mediaTime)
                );
              if (uniqueFrame && segment.keyframeFile) {
                keyframeFile = await copyMedia(segment.keyframeFile).catch((error) => {
                  if (error.code !== 'ENOENT') throw error;
                  return undefined;
                });
              }
              transfer.push({
                ...segment,
                id: `seg_${randomUUID()}`,
                itemId: pin.id,
                keyframeFile
              });
            }
            if (transfer.length)
              linked.push({ ...critique, id: `crit_${randomUUID()}`, segments: transfer });
            if (keep.length || !transfer.length) remaining.push({ ...critique, segments: keep });
          }

          moved = { id: destinationId, title: destination.title, itemId };
          record = {
            source: {
              ...source,
              items: source.items.filter((entry) => entry.id !== itemId),
              critiques: remaining,
              pinMoves: { ...source.pinMoves, [operationId]: moved }
            },
            destination: {
              ...destination,
              items: [...destination.items, pin],
              critiques: [...destination.critiques, ...linked]
            }
          };
          await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx' });
          await fs.rename(temporary, file);
        } catch (error) {
          await Promise.allSettled([
            fs.rm(temporary, { force: true }),
            ...copied.map((name) => fs.rm(path.join(to, name), { force: true }))
          ]);
          throw error;
        }

        const entry = { ...record, file };
        pending.set(sourceId, entry);
        pending.set(destinationId, entry);
        await finish(entry);
        return moved;
      })
    );
  }

  return { move, recover, recoverBoard };
}
