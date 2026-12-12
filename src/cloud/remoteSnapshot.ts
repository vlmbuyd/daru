import {emptySnapshot, type Snapshot} from './merge';

type Row = {revision: number; body?: unknown} | null;
type Remote = {revision: number; snapshot: Snapshot};

/** The cache belongs to one sync session; only the revision is polled after its first read. */
export function remoteSnapshotReader(fetch: (includeBody: boolean) => Promise<Row>, check: (body: unknown) => Snapshot) {
  let cached: Remote | undefined;
  const revisionOf = (row: Row) => {
    const revision = row?.revision ?? 0;
    if (!Number.isSafeInteger(revision) || revision < 0) throw Error('Invalid workspace revision');
    return revision;
  };
  return {
    async read(): Promise<Remote> {
      const full = !cached;
      let row = await fetch(full);
      let revision = revisionOf(row);
      if (cached?.revision === revision) return cached;
      if (!full && revision > 0) {
        // The full response may already contain a newer revision than the probe.
        row = await fetch(true);
        revision = revisionOf(row);
      }
      const snapshot = revision > 0 ? check(row!.body) : emptySnapshot();
      cached = {revision, snapshot};
      return cached;
    },
    committed(revision: number, snapshot: Snapshot) {
      revisionOf({revision});
      cached = {revision, snapshot};
    },
  };
}
