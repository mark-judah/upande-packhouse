import { create } from 'zustand';
import { karenIssuingApi } from '../api/karen-issuing-api';
import type {
  RawIssueResponse,
  RawPackingListResponse,
  RawReadyOrder,
  RawReadyOrdersResponse,
  RawReadySaleOrderItem,
} from '../api/karen-issuing-api';
import { mapAxiosError } from '@/src/core/api/client';
import { readUserStation } from '@/src/core/tenant/user-station';
import { tomorrowISO } from '@/src/core/date';

/** Normalised packing-list row used by the screen. */
export type PackingItem = {
  variety: string;
  bucket: string;
  stemLength: string;
  shelf: string;
  saleOrderItem: string;
  oplName: string;
  qty: string;
  team: string;
  mixed: number;
  downgradeTo: string | null;
  isIssued: boolean;
  /** Allocated at a remote farm: issued once the truck brings it and it is shelved. */
  waitingTransfer: string | null;
  /** Production Settings: listed while still on its way, so one that never comes can be replaced. */
  showWhileWaiting: boolean;
  /** Marked not found at its farm: never coming -- replace it, or complete the order short. */
  notFound: boolean;
  /** Rejected whole in Coldroom QC: shown REJECTED, replaced like a not-found bucket. */
  rejected?: boolean;
  /** Progressive Issuing: its box is not complete yet (why) -- greyed out, issued once the box is. */
  boxWaiting: string | null;
  /** Reported not found (at its farm or here), or the bucket replacing one: the report and its shelf photo. */
  notFoundReport: NotFoundReportInfo | null;
  /** Stems the bucket holds on its shelf; more than `qty` means only `qty` are taken and it goes back. */
  bucketStems: number | null;
  /** Sale order lines this bucket feeds on the OPL; each is issued on its own. */
  lines: PackingLine[];
};

export type PackingLine = {
  saleOrderItem: string;
  qty: number;
  isIssued: boolean;
};

/** Why an allocated bucket is replaced (Bucket Replacement.reason). */
export type ReplaceReason = 'Missing' | 'Damaged' | 'Wrong variety' | 'Issued offline';
export const REPLACE_REASONS: ReplaceReason[] = ['Missing', 'Damaged', 'Wrong variety', 'Issued offline'];

/** "Issued offline": the lines (OPL teams) the bucket already went to, and whether
 *  one is this OPL's own line -- then it is marked issued instead of replaced. */
export type IssuedOfflineInfo =
  | {
      kind: 'ok';
      line: string;
      sameLine: boolean;
      issuedTo: { opl: string; orderName: string; team: string; sameLine: boolean }[];
    }
  | { kind: 'error'; message: string };

export type ReplacementCandidate = {
  bucket: string;
  shelf: string | null;
  stemLength: string | null;
  availableQty: number | null;
  harvestDate: string | null;
  /** In a remote cold store: it comes on a truck, first in line. Null at the sales farm. */
  remoteFarm: string | null;
};

/** The Replace sheet for one packing-list bucket. */
/** A bucket reported not found: the shelf the system put it on, scanned, and the uploaded photo of it. */
export type NotFoundReport = { shelf: string; photo: string };

/** A not-found report as the issuing list shows it. */
export type NotFoundReportInfo = {
  bucket: string;
  replacedBy: string;
  shelf: string;
  photo: string;
  by: string;
  at: string;
  farm: string;
  /** Missing, Damaged, Wrong variety or Issued offline. */
  reason: string;
};

export type ReplaceSheet = {
  item: PackingItem;
  loading: boolean;
  candidates: ReplacementCandidate[];
  neededQty: number | null;
  /** Why nothing can be offered, when that is the answer. */
  message: string | null;
  submitting: boolean;
  /** Why the last replace / mark issued failed, shown in the sheet (a toast would sit behind it). */
  error?: string | null;
  /** Other pick lists that still have this bucket to issue. */
  alsoOn?: { opl: string; orderName: string }[];
};

export type IssueOutcome =
  | { kind: 'success'; bucket: string; message?: string }
  | { kind: 'error';   bucket: string | null; message: string };

/** One Order Pick List ready to be issued — the issuing unit. A sale order
 *  can have several of these (e.g. split by team); each is its own row. */
export type ReadyOrder = {
  oplName: string;
  /** A webstore order of Grade B flowers. */
  qualityB: boolean;
  /** Progressive Issuing: a draft issued box by box -- its complete boxes of all of them. */
  progressive: { ready: number; total: number; open: boolean; waiting: string } | null;
  name: string;
  customer: string;
  varieties: string[];
  stemLengths: string[];
  qty: string;
  itemGroups: string[];
  teams: string[];
  /** Its team's place on the Packhouse Schedule (0 = not scheduled). */
  schedule: number;
  scheduleTeam: string;
  /** The team's next order to issue. */
  isNext: boolean;
  /** "Wham (50cm)" per variety with its own stem lengths. */
  varietyLengths: string[];
  issuedBuckets: number;
  totalBuckets: number;
  issuedPct: number;
  /** Stems issued of all its buckets' stems, not-found ones included (the server's basis). */
  issuedStemPct: number;
  issuedStems: number;
  totalStems: number;
  /** Unissued rows still coming by truck. */
  movingRows: number;
  comingBuckets: number;
  comingFrom: string[];
  /** Production Settings: Pack While Waiting is offered from this issued %. */
  packWaitingPct: number;
  /** Done for the schedule: every bucket issued, not-found ones aside (issuedPct counts them). */
  issueDone: boolean;
  /** The server allows Pack While Waiting now; null = an older server that doesn't say. */
  packWaiting: boolean | null;
  waitsFor: number;
  /** Still a draft: a farm marked buckets not found and nothing else is coming. */
  draft: boolean;
  /** Buckets marked not found, and their stems as a share of the order. */
  notFound: number;
  shortStems: number;
  shortPct: number;
  /** Completed short: what was issued is the order. */
  shortAccepted: boolean;
};

type State = {
  ordersLoading: boolean;
  availableOrders: ReadyOrder[];
  /** Day being viewed (YYYY-MM-DD). Defaults to tomorrow — pack/issue today for tomorrow's shipments; lets users pick other days. */
  selectedDate: string;
  /** Active item-group filter for the order picker; null = show all. */
  selectedItemGroup: string | null;
  /** Active team filter for the order picker; null = show all. */
  selectedTeam: string | null;

  packingLoading: boolean;
  /** Currently selected Order Pick List name (the issuing unit). */
  selectedOpl: string | null;
  packingItems: PackingItem[];

  submitting: boolean;
  lastOutcome: IssueOutcome | null;
  replace: ReplaceSheet | null;

  loadOrders: () => Promise<void>;
  setDate: (date: string) => Promise<void>;
  setItemGroup: (group: string | null) => void;
  setTeam: (team: string | null) => void;
  selectOrder: (oplName: string) => Promise<void>;
  /** Parse a scanned bucket QR, find the matching packing line, submit. */
  submitScan: (raw: string) => Promise<IssueOutcome>;
  /** Open the Replace sheet for a bucket that cannot be found. */
  openReplace: (item: PackingItem) => Promise<void>;
  closeReplace: () => void;
  /** Complete the selected order without its not-found buckets (short), for packing. */
  completeShort: () => Promise<{ ok: boolean; message: string }>;
  packWhileWaiting: () => Promise<{ ok: boolean; message: string }>;
  /** Swap the bucket for `newBucket`; the packing list reloads to show it. */
  confirmReplace: (
    newBucket: string,
    reason: ReplaceReason,
    report?: NotFoundReport,
  ) => Promise<{ ok: boolean; message: string }>;
  /** "Issued offline": where the Replace sheet's bucket was already issued. */
  issuedOfflineInfo: () => Promise<IssuedOfflineInfo>;
  /** Issued offline to this OPL's own line: mark it issued; the packing list reloads. */
  markIssuedOffline: (report?: NotFoundReport) => Promise<{ ok: boolean; message: string }>;
  /** Not on its shelf and nothing to replace it: marked not found; the order is then completed short. */
  markNotFound: (report: NotFoundReport) => Promise<{ ok: boolean; message: string }>;
  /** Quality B: buckets from other farms are in at the sales farm -- all still on their way, or `bucket` only. */
  arriving: boolean;
  markArrived: (bucket?: string) => Promise<{ ok: boolean; message: string }>;
  reset: () => void;
};

/** Normalise a value (string or list) into a clean string list. */
function toStringList(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value : value != null ? [value] : [];
  return raw
    .filter((s): s is string => typeof s === 'string')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Coerce one raw entry (bare name or enriched object) into a ReadyOrder.
 *  A bare string has no OPL identity — skipped, since every entry the
 *  backend actually sends now carries `opl_name`. */
function toReadyOrder(entry: string | RawReadyOrder): ReadyOrder | null {
  if (typeof entry === 'string') return null;
  if (!entry || typeof entry !== 'object') return null;

  const oplName = (entry.opl_name ?? '').toString().trim();
  if (!oplName) return null;

  const name = (
    entry.name ??
    entry.order ??
    entry.sale_order ??
    entry.custom_order_name ??
    oplName
  )
    .toString()
    .trim();

  return {
    oplName,
    qualityB: !!Number(entry.quality_b ?? 0),
    progressive: entry.progressive
      ? {
          ready: Number(entry.progressive.ready ?? 0),
          total: Number(entry.progressive.total ?? 0),
          open: entry.progressive.open !== false,
          waiting: (entry.progressive.waiting ?? '').toString(),
        }
      : null,
    name,
    customer: (entry.customer ?? '').toString().trim(),
    varieties: toStringList(entry.varieties),
    stemLengths: toStringList(entry.stem_lengths),
    qty: (entry.qty ?? '').toString(),
    itemGroups: toStringList(entry.custom_item_group ?? entry.item_group),
    teams: toStringList(entry.custom_team ?? entry.team),
    schedule: Number(entry.schedule ?? 0) || 0,
    scheduleTeam: (entry.schedule_team ?? '').toString(),
    isNext: !!entry.is_next,
    varietyLengths: toStringList(entry.variety_lengths),
    issuedBuckets: Number(entry.issued_buckets ?? 0),
    totalBuckets: Number(entry.total_buckets ?? 0),
    issuedPct: Number(entry.issued_pct ?? 0),
    issuedStemPct: Number(entry.issued_stem_pct ?? entry.issued_pct ?? 0),
    issuedStems: Number(entry.issued_stems ?? 0),
    totalStems: Number(entry.total_stems ?? 0),
    movingRows: Number(entry.moving_rows ?? 0),
    comingBuckets: Number(entry.coming_buckets ?? 0),
    comingFrom: toStringList(entry.coming_from),
    packWaitingPct: Number(entry.pack_waiting_pct ?? 50),
    issueDone: entry.issue_done == null ? Number(entry.issued_pct ?? 0) >= 100 : !!entry.issue_done,
    packWaiting: entry.pack_waiting == null ? null : !!entry.pack_waiting,
    waitsFor: Number(entry.waits_for ?? 0),
    draft: !!entry.draft,
    notFound: Number(entry.not_found ?? 0),
    shortStems: Number(entry.short_stems ?? 0),
    shortPct: Number(entry.short_pct ?? 0),
    shortAccepted: !!entry.short_accepted,
  };
}

/** pack_while_waiting_replacement's rules, for an order's issued share after a scan:
 *  not completed short, nothing still coming by truck, not fully issued, and at least
 *  the Production Settings share of its stems issued. */
export function canPackWaiting(o: ReadyOrder): boolean {
  return (
    !o.shortAccepted &&
    !o.movingRows &&
    o.issuedStems < o.totalStems &&
    o.issuedStemPct >= o.packWaitingPct
  );
}

export function extractOrders(raw: RawReadyOrdersResponse): ReadyOrder[] {
  // Real Frappe response: `{message: "Found N pick lists…", orders: [...]}`.
  // The orders live at the top level — `message` is a human-readable string.
  // We also tolerate the legacy nested shapes for safety.
  //
  // One row PER ORDER PICK LIST — never merged by sale order name. A sale
  // order can have several OPLs (e.g. split by team), each with its own
  // customer/variety/qty and its own buckets to issue.
  let list: (string | RawReadyOrder)[] = [];
  if (Array.isArray(raw?.orders)) {
    list = raw.orders;
  } else {
    const m = raw?.message;
    if (Array.isArray(m)) list = m;
    else if (m && typeof m !== 'string') list = m.orders ?? [];
  }

  const byOpl = new Map<string, ReadyOrder>();
  for (const entry of list) {
    const ro = toReadyOrder(entry);
    if (!ro) continue;
    byOpl.set(ro.oplName, ro);
  }
  return [...byOpl.values()];
}

function extractPackingList(raw: RawPackingListResponse): PackingItem[] {
  // Real shape: `{message: "…", packing_list: [...]}` — top-level array.
  let rows: RawReadySaleOrderItem[] = [];
  if (Array.isArray(raw?.packing_list)) {
    rows = raw.packing_list;
  } else {
    const m = raw?.message;
    if (m && typeof m !== 'string') {
      rows = Array.isArray(m) ? m : (m.packing_list ?? []);
    }
  }
  // The OPL holds one Pick List Item PER BOX (and per sale order line), so a
  // single bucket arrives as several rows. Show it once per OPL; the lines
  // stay inside it because the server still issues each line separately.
  const merged = new Map<string, PackingItem>();
  for (const r of rows) {
    const bucket = (r.bucket ?? '').toString();
    const oplName = (r.opl_name ?? '').toString();
    const saleOrderItem = (r.custom_sale_order_item ?? '').toString();
    const qty = Number(r.qty) || 0;
    const isIssued = r.is_issued === true || r.is_issued === 1;
    const variety = (r.variety ?? '').toString();
    const stemLength = (r.stem_length ?? '').toString();
    const key = `${oplName}|${bucket.toLowerCase()}`;

    let item = merged.get(key);
    if (!item) {
      item = {
        variety,
        bucket,
        stemLength,
        shelf:         (r.shelf ?? '').toString(),
        saleOrderItem,
        oplName,
        qty:           '0',
        team:          (r.team ?? 'Unassigned').toString(),
        mixed:         typeof r.mixed === 'number' ? r.mixed : 0,
        downgradeTo:   r.downgrade_to ? r.downgrade_to.toString() : null,
        isIssued:      true,
        waitingTransfer: null,
        showWhileWaiting: false,
        notFound:      false,
        boxWaiting:    null,
        notFoundReport: null,
        bucketStems:   null,
        lines:         [],
      };
      merged.set(key, item);
    } else {
      item.variety = joinDistinct(item.variety, variety);
      item.stemLength = joinDistinct(item.stemLength, stemLength);
      if (typeof r.mixed === 'number' && r.mixed) item.mixed = r.mixed;
      if (!item.downgradeTo && r.downgrade_to) item.downgradeTo = r.downgrade_to.toString();
    }

    if (r.waiting_transfer) item.waitingTransfer = (r.transfer_farm ?? '').toString() || 'remote farm';
    if (r.show_while_waiting) item.showWhileWaiting = true;
    if (r.not_found) item.notFound = true;
    if (r.rejected) item.rejected = true;
    if (r.box_waiting) item.boxWaiting = r.box_waiting.toString();
    if (typeof r.bucket_stems === 'number') item.bucketStems = r.bucket_stems;
    if (r.not_found_report && !item.notFoundReport) {
      const nf = r.not_found_report;
      item.notFoundReport = {
        bucket: (nf.bucket ?? bucket).toString(),
        replacedBy: (nf.replaced_by ?? '').toString(),
        shelf: (nf.shelf ?? '').toString(),
        photo: (nf.photo ?? '').toString(),
        by: (nf.by ?? '').toString(),
        at: (nf.at ?? '').toString(),
        farm: (nf.farm ?? '').toString(),
        reason: (nf.reason ?? 'Missing').toString(),
      };
    }
    item.qty = String((Number(item.qty) || 0) + qty);
    item.isIssued = item.isIssued && isIssued;
    const line = item.lines.find((l) => l.saleOrderItem === saleOrderItem);
    if (line) {
      line.qty += qty;
      line.isIssued = line.isIssued && isIssued;
    } else {
      item.lines.push({ saleOrderItem, qty, isIssued });
    }
  }
  // shelves in ascending order (G2M, G3M ... G10M), the way the issuer walks them; no shelf last
  return [...merged.values()].sort((a, b) => compareShelves(a.shelf, b.shelf));
}

/** Natural shelf order: letter prefix, the number as a number, then the suffix. */
function compareShelves(a: string, b: string): number {
  const key = (s: string): [number, string, number, string] => {
    const v = (s || '').trim().toUpperCase();
    const m = v.match(/^(\D*)(\d+)(.*)$/);
    return m ? [0, m[1], Number(m[2]), m[3]] : [v ? 0 : 1, v, -1, ''];
  };
  const x = key(a);
  const y = key(b);
  return x[0] - y[0] || x[1].localeCompare(y[1]) || x[2] - y[2] || x[3].localeCompare(y[3]);
}

function joinDistinct(list: string, value: string): string {
  if (!value) return list;
  const parts = list ? list.split(', ') : [];
  return parts.includes(value) ? list : [...parts, value].join(', ');
}

function extractMessage(raw: RawIssueResponse): string | undefined {
  const m = raw?.message;
  if (!m) return undefined;
  if (typeof m === 'string') return m;
  return m.message;
}

/** Pull a bucket id out of a scan payload. Accepts:
 *  - bare strings (just the bucket id)
 *  - {"bucket_id":"…"} or {"id":"…"}
 *  - {"BUCK-001":"bucket", …}   ← legacy QR shape */
function extractBucketIdFromScan(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('{')) return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (typeof parsed.bucket_id === 'string' && parsed.bucket_id.trim()) {
      return parsed.bucket_id.trim();
    }
    if (typeof parsed.id === 'string' && parsed.id.trim()) {
      return parsed.id.trim();
    }
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'bucket') return k;
    }
    return '';
  } catch {
    return '';
  }
}

export const useKarenIssuingStore = create<State>((set, get) => ({
  ordersLoading: false,
  availableOrders: [],
  selectedDate: tomorrowISO(),
  selectedItemGroup: null,
  selectedTeam: null,

  packingLoading: false,
  selectedOpl: null,
  packingItems: [],

  submitting: false,
  lastOutcome: null,
  replace: null,

  loadOrders: async () => {
    set({ ordersLoading: true });
    try {
      const station = await readUserStation();
      const raw = await karenIssuingApi.fetchReadyOrders(get().selectedDate, station?.userFarm);
      // Drop stale filters if the reloaded orders no longer contain them.
      const orders = extractOrders(raw);
      const groups = new Set(orders.flatMap((o) => o.itemGroups));
      const teams = new Set(orders.flatMap((o) => o.teams));
      set((s) => ({
        availableOrders: orders,
        ordersLoading: false,
        selectedItemGroup:
          s.selectedItemGroup && groups.has(s.selectedItemGroup) ? s.selectedItemGroup : null,
        selectedTeam: s.selectedTeam && teams.has(s.selectedTeam) ? s.selectedTeam : null,
      }));
    } catch (err) {
      const message = mapAxiosError(err).message || 'Could not load sale orders.';
      set({
        availableOrders: [],
        ordersLoading: false,
        selectedItemGroup: null,
        selectedTeam: null,
        lastOutcome: { kind: 'error', bucket: null, message },
      });
    }
  },

  setDate: async (date) => {
    // New day: clear the selected OPL + packing list, then refetch.
    set({
      selectedDate: date,
      selectedOpl: null,
      packingItems: [],
      selectedItemGroup: null,
      selectedTeam: null,
      lastOutcome: null,
    });
    await get().loadOrders();
  },

  setItemGroup: (group) => set({ selectedItemGroup: group }),
  setTeam: (team) => set({ selectedTeam: team }),

  selectOrder: async (oplName) => {
    set({
      selectedOpl: oplName,
      packingItems: [],
      packingLoading: true,
      lastOutcome: null,
    });
    try {
      const raw = await karenIssuingApi.fetchPackingList(oplName);
      set({ packingItems: extractPackingList(raw), packingLoading: false });
    } catch (err) {
      const message = mapAxiosError(err).message || 'Could not load packing list.';
      set({
        packingItems: [],
        packingLoading: false,
        lastOutcome: { kind: 'error', bucket: null, message },
      });
    }
  },

  submitScan: async (raw) => {
    const state = get();
    if (!state.selectedOpl) {
      const out: IssueOutcome = {
        kind: 'error',
        bucket: null,
        message: 'Pick a pick list before scanning.',
      };
      set({ lastOutcome: out });
      return out;
    }

    const bucketId = extractBucketIdFromScan(raw);
    if (!bucketId) {
      const out: IssueOutcome = {
        kind: 'error',
        bucket: null,
        message: 'Could not read a bucket ID from that scan.',
      };
      set({ lastOutcome: out });
      return out;
    }

    let match = state.packingItems.find(
      (it) => it.bucket.toLowerCase() === bucketId.toLowerCase(),
    );

    if (!match) {
      // Not on the pick list: a Quality B pick list may take any Grade B bucket of a variety it still needs
      // (the server decides, and puts it on that row); anything else is refused as before.
      let message = `Bucket ${bucketId} isn't allocated to ${state.selectedOpl}.`;
      try {
        await karenIssuingApi.takeScannedBucket({ opl_name: state.selectedOpl, bucket: bucketId });
        const raw = await karenIssuingApi.fetchPackingList(state.selectedOpl);
        const items = extractPackingList(raw);
        set({ packingItems: items });
        match = items.find((it) => it.bucket.toLowerCase() === bucketId.toLowerCase());
      } catch (err) {
        message = mapAxiosError(err).message || message;
      }
      if (!match) {
        const out: IssueOutcome = { kind: 'error', bucket: bucketId, message };
        set({ lastOutcome: out });
        return out;
      }
    }
    if (match.lines.some((l) => !l.saleOrderItem)) {
      const out: IssueOutcome = {
        kind: 'error',
        bucket: bucketId,
        message: `Bucket ${bucketId} has no Sale Order Item — server data is incomplete.`,
      };
      set({ lastOutcome: out });
      return out;
    }
    const pending = match.lines.filter((l) => !l.isIssued);
    if (match.isIssued || pending.length === 0) {
      const out: IssueOutcome = {
        kind: 'error',
        bucket: bucketId,
        message: `Bucket ${bucketId} is already issued.`,
      };
      set({ lastOutcome: out });
      return out;
    }

    if (match.boxWaiting && !match.waitingTransfer) {
      const out: IssueOutcome = {
        kind: 'error',
        bucket: bucketId,
        message: `Bucket ${bucketId} is in a box that is not complete yet (${match.boxWaiting}). Issue it once its box is.`,
      };
      set({ lastOutcome: out });
      return out;
    }

    if (match.waitingTransfer) {
      const out: IssueOutcome = {
        kind: 'error',
        bucket: bucketId,
        message: `Bucket ${bucketId} is waiting for transfer from ${match.waitingTransfer}. ${
          state.availableOrders.find((o) => o.oplName === match.oplName)?.qualityB
            ? 'Mark it arrived, then scan it.'
            : 'Issue it once it arrives and is shelved.'
        }`,
      };
      set({ lastOutcome: out });
      return out;
    }

    set({ submitting: true });
    // One scan hands over the whole bucket: issue each of its outstanding
    // lines in turn, stopping at the first the server rejects.
    const issued = new Set<string>();
    const messages: string[] = [];
    let failure: string | null = null;
    for (const line of pending) {
      try {
        const res = await karenIssuingApi.issueBucket({
          bucket: match.bucket,
          sale_order_item: line.saleOrderItem,
          opl_name: match.oplName,
        });
        issued.add(line.saleOrderItem);
        const m = extractMessage(res);
        if (m) messages.push(m);
      } catch (err) {
        failure = mapAxiosError(err).message || 'Issue failed.';
        break;
      }
    }

    // Optimistically mark the issued lines so the operator sees immediate
    // feedback without waiting for a re-fetch.
    const updated = get().packingItems.map((it) => {
      if (it !== match && !(it.oplName === match.oplName && it.bucket === match.bucket)) return it;
      const lines = it.lines.map((l) =>
        issued.has(l.saleOrderItem) ? { ...l, isIssued: true } : l,
      );
      return { ...it, lines, isIssued: lines.every((l) => l.isIssued) };
    });

    const out: IssueOutcome = failure
      ? { kind: 'error', bucket: bucketId, message: failure }
      : { kind: 'success', bucket: bucketId, message: [...new Set(messages)].join('\n') || undefined };
    // Progress on the order list: the bucket counts once all its lines are issued, and
    // a fully issued order moves to the bottom of the list.
    const nowIssued =
      !match.isIssued &&
      updated.some((it) => it.bucket === match.bucket && it.oplName === match.oplName && it.isIssued);
    // Stems issued by this scan, for the order's issued share (Pack While Waiting's basis).
    const stemsNow = match.lines.reduce((sum, l) => sum + (issued.has(l.saleOrderItem) ? l.qty : 0), 0);
    const availableOrders =
      nowIssued || stemsNow
        ? get()
            .availableOrders.map((o) => {
              if (o.oplName !== match.oplName) return o;
              const next = { ...o };
              if (nowIssued && o.totalBuckets) {
                next.issuedBuckets = Math.min(o.totalBuckets, o.issuedBuckets + 1);
                next.issuedPct = Math.round((100 * next.issuedBuckets) / o.totalBuckets);
                if (next.issuedBuckets >= o.totalBuckets) next.issueDone = true;
              }
              if (stemsNow && o.totalStems) {
                next.issuedStems = Math.min(o.totalStems, o.issuedStems + stemsNow);
                next.issuedStemPct = Math.round((100 * next.issuedStems) / o.totalStems);
                if (o.packWaiting !== null) next.packWaiting = canPackWaiting(next);
              }
              return next;
            })
            .sort((a, b) => Number(a.issueDone) - Number(b.issueDone))
        : get().availableOrders;
    set({ submitting: false, packingItems: updated, lastOutcome: out, availableOrders });
    return out;
  },

  openReplace: async (item) => {
    const opl = get().selectedOpl;
    if (!opl) return;
    const pendingLine = item.lines.find((l) => !l.isIssued)?.saleOrderItem;
    set({
      replace: { item, loading: true, candidates: [], neededQty: null, message: null, submitting: false },
    });
    try {
      const res = await karenIssuingApi.fetchReplacementOptions({
        opl_name: opl,
        bucket: item.bucket,
        sale_order_item: pendingLine || undefined,
      });
      if (get().replace?.item !== item) return; // closed or moved on meanwhile
      set({
        replace: {
          item,
          loading: false,
          neededQty: typeof res.needed_qty === 'number' ? res.needed_qty : null,
          message: res.found ? res.message || null : res.message || 'No bucket can replace this one.',
          submitting: false,
          alsoOn: (res.also_on ?? []).map((o) => ({ opl: o.opl, orderName: o.order_name || o.opl })),
          candidates: (res.candidates ?? []).map((c) => ({
            bucket: c.new_bucket,
            shelf: c.shelf ?? null,
            stemLength: c.stem_length ?? null,
            availableQty: typeof c.available_qty === 'number' ? c.available_qty : null,
            harvestDate: c.harvest_date ?? null,
            remoteFarm: c.remote ? c.farm || 'remote farm' : null,
          })),
        },
      });
    } catch (err) {
      if (get().replace?.item !== item) return;
      set({
        replace: {
          item,
          loading: false,
          candidates: [],
          neededQty: null,
          message: mapAxiosError(err).message || 'Could not load replacements.',
          submitting: false,
        },
      });
    }
  },

  closeReplace: () => set({ replace: null }),

  completeShort: async () => {
    const opl = get().selectedOpl;
    if (!opl) return { ok: false, message: 'Pick an order first.' };
    try {
      const res = (await karenIssuingApi.completeShort(opl))?.message;
      if (!res?.success) return { ok: false, message: res?.message || 'Could not complete the order.' };
      await get().loadOrders();
      await get().selectOrder(opl);
      return { ok: true, message: res.message || 'Completed short.' };
    } catch (err) {
      return { ok: false, message: mapAxiosError(err).message || 'Could not complete the order.' };
    }
  },

  packWhileWaiting: async () => {
    const opl = get().selectedOpl;
    if (!opl) return { ok: false, message: 'Pick an order first.' };
    try {
      const res = (await karenIssuingApi.packWhileWaiting(opl))?.message;
      if (!res?.success) return { ok: false, message: res?.message || 'Could not send the order to packing.' };
      await get().loadOrders();
      await get().selectOrder(opl);
      return { ok: true, message: res.message || 'Sent to packing.' };
    } catch (err) {
      return { ok: false, message: mapAxiosError(err).message || 'Could not send the order to packing.' };
    }
  },

  confirmReplace: async (newBucket, reason, report) => {
    const sheet = get().replace;
    const opl = get().selectedOpl;
    if (!sheet || !opl) return { ok: false, message: 'Nothing to replace.' };
    set({ replace: { ...sheet, submitting: true, error: null } });
    try {
      const res = await karenIssuingApi.replaceBucket({
        opl_name: opl,
        bucket: sheet.item.bucket,
        new_bucket_id: newBucket,
        reason,
        sale_order_item: sheet.item.lines.find((l) => !l.isIssued)?.saleOrderItem || undefined,
        scanned_shelf: report?.shelf,
        shelf_photo: report?.photo,
      });
      if (!res.success) {
        const message = res.message || 'The replacement failed.';
        set({ replace: { ...sheet, submitting: false, error: message } });
        return { ok: false, message };
      }
      set({ replace: null });
      // The OPL now lists the replacement; scanning it issues it as usual.
      await get().selectOrder(opl);
      // from a remote cold store: it comes on a truck; here: fetch it and scan it
      if (res.remote) return { ok: true, message: res.message || `${newBucket} comes on the next truck.` };
      const where = res.shelf ? ` from shelf ${res.shelf}` : '';
      return { ok: true, message: `${sheet.item.bucket} replaced. Fetch ${newBucket}${where} and scan it.` };
    } catch (err) {
      const message = mapAxiosError(err).message || 'The replacement failed.';
      set({ replace: { ...sheet, submitting: false, error: message } });
      return { ok: false, message };
    }
  },

  issuedOfflineInfo: async () => {
    const sheet = get().replace;
    const opl = get().selectedOpl;
    if (!sheet || !opl) return { kind: 'error', message: 'Nothing to check.' };
    try {
      const res = await karenIssuingApi.fetchIssuedOfflineInfo({
        opl_name: opl,
        bucket: sheet.item.bucket,
        sale_order_item: sheet.item.lines.find((l) => !l.isIssued)?.saleOrderItem || undefined,
      });
      if (!res.success) return { kind: 'error', message: res.message || 'Could not check where it was issued.' };
      return {
        kind: 'ok',
        line: res.line ?? '',
        sameLine: !!res.same_line,
        issuedTo: (res.issued_to ?? []).map((r) => ({
          opl: r.opl,
          orderName: r.order_name || r.opl,
          team: r.team ?? '',
          sameLine: !!r.same_line,
        })),
      };
    } catch (err) {
      return { kind: 'error', message: mapAxiosError(err).message || 'Could not check where it was issued.' };
    }
  },

  arriving: false,

  markArrived: async (bucket) => {
    const opl = get().selectedOpl;
    if (!opl) return { ok: false, message: 'Pick a pick list first.' };
    set({ arriving: true });
    try {
      const res = await karenIssuingApi.markArrived({ opl_name: opl, ...(bucket ? { bucket } : {}) });
      const arrived = res.message?.arrived ?? [];
      set({ arriving: false });
      await get().selectOrder(opl);
      return {
        ok: true,
        message: `${arrived.length === 1 ? arrived[0] : `${arrived.length} buckets`} arrived at ${res.message?.sales_farm || 'the sales farm'}`,
      };
    } catch (err) {
      set({ arriving: false });
      return { ok: false, message: mapAxiosError(err).message || 'Could not mark it arrived.' };
    }
  },

  markNotFound: async (report) => {
    const sheet = get().replace;
    const opl = get().selectedOpl;
    if (!sheet || !opl) return { ok: false, message: 'Nothing to mark.' };
    set({ replace: { ...sheet, submitting: true, error: null } });
    try {
      const res = await karenIssuingApi.markNotFound({
        opl_name: opl,
        bucket: sheet.item.bucket,
        sale_order_item: sheet.item.lines.find((l) => !l.isIssued)?.saleOrderItem || undefined,
        scanned_shelf: report.shelf,
        shelf_photo: report.photo,
      });
      if (!res.success) {
        const message = res.message || 'Could not mark it not found.';
        set({ replace: { ...sheet, submitting: false, error: message } });
        return { ok: false, message };
      }
      set({ replace: null });
      await get().selectOrder(opl);
      return { ok: true, message: res.message || `${sheet.item.bucket} marked not found.` };
    } catch (err) {
      const message = mapAxiosError(err).message || 'Could not mark it not found.';
      set({ replace: { ...sheet, submitting: false, error: message } });
      return { ok: false, message };
    }
  },

  markIssuedOffline: async (report) => {
    const sheet = get().replace;
    const opl = get().selectedOpl;
    if (!sheet || !opl) return { ok: false, message: 'Nothing to mark.' };
    set({ replace: { ...sheet, submitting: true, error: null } });
    try {
      const res = await karenIssuingApi.markIssuedOffline({
        opl_name: opl,
        bucket: sheet.item.bucket,
        sale_order_item: sheet.item.lines.find((l) => !l.isIssued)?.saleOrderItem || undefined,
        scanned_shelf: report?.shelf,
        shelf_photo: report?.photo,
      });
      if (!res.success) {
        const message = res.message || 'Could not mark it issued.';
        set({ replace: { ...sheet, submitting: false, error: message } });
        return { ok: false, message };
      }
      set({ replace: null });
      await get().selectOrder(opl);
      return { ok: true, message: res.message || `${sheet.item.bucket} marked issued.` };
    } catch (err) {
      const message = mapAxiosError(err).message || 'Could not mark it issued.';
      set({ replace: { ...sheet, submitting: false, error: message } });
      return { ok: false, message };
    }
  },

  reset: () =>
    set({
      ordersLoading: false,
      availableOrders: [],
      selectedDate: tomorrowISO(),
      selectedItemGroup: null,
      selectedTeam: null,
      packingLoading: false,
      selectedOpl: null,
      packingItems: [],
      submitting: false,
      lastOutcome: null,
      replace: null,
    }),
}));
