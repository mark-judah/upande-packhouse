import { api } from "@/src/core/api/client";

/**
 * Open sea freight orders (Sales Order Mode Of Transport = Sea Freight), backed by
 * upande_packhouse.api.sea_freight.orders: per line what was ordered, harvested for the
 * order (tagged by the production app), received here, and the order's pick list.
 */
export type SeaFreightLine = {
  name: string;
  itemCode: string;
  itemName: string;
  stemLength: string;
  orderedStems: number;
  harvestedStems: number;
  receivedStems: number;
};

/** A bucket harvested for the order: what the receive scan expects. */
export type SeaFreightBucket = {
  bucket: string;
  itemCode: string;
  salesOrderItem: string;
  stems: number;
  greenhouse: string;
  /** Harvested at this farm; `hub` is the sales farm the order's buckets go to. */
  farm: string;
  hub: string;
  /** Received at a remote farm: trucked to the hub, scanned in on arrival. */
  remote: boolean;
  loaded: boolean;
  arrived: boolean;
};

export type SeaFreightGradedBunch = {
  bunch: string;
  stems: number;
  dipped: boolean;
};

export type SeaFreightGradingBucket = {
  bucket: string;
  salesOrder: string;
  orderName: string;
  customer: string;
  soItem: string;
  variety: string;
  stemLength: string;
  stems: number;
  gradedStems: number;
  bunches: SeaFreightGradedBunch[];
  /** The order's sea freight pick list made. */
  pickListMade: boolean;
  /** Issued by scan to a grading team. */
  issued: boolean;
  team: string;
  plannedTeam: string;
  teams: string[];
};

export type SeaFreightOrder = {
  name: string;
  /** The Sales Order's order name (custom_order_name), when set. */
  orderName: string;
  /** Harvesting marked 100% done in the production app: ready to receive. */
  harvestDone: boolean;
  /** Received here: its pick lists exist and it packs like any order. */
  received: boolean;
  pickLists: string[];
  buckets: SeaFreightBucket[];
  customer: string;
  deliveryDate: string;
  status: string;
  /** Its place in the planned sequence for the delivery day (0: not planned) and the team packing it. */
  sequence: number;
  team: string;
  orderedStems: number;
  harvestedStems: number;
  receivedStems: number;
  packedStems: number;
  pickList: string | null;
  items: SeaFreightLine[];
};

type RawLine = {
  name?: string;
  item_code?: string;
  item_name?: string;
  stem_length?: string;
  ordered_stems?: number;
  harvested_stems?: number;
  received_stems?: number;
};

type RawOrder = {
  name?: string;
  order_name?: string;
  harvest_done?: boolean;
  received?: boolean;
  pick_lists?: string[];
  buckets?: {
    bucket?: string;
    item_code?: string;
    sales_order_item?: string;
    stems?: number;
    greenhouse?: string;
    farm?: string;
    hub?: string;
    remote?: boolean;
    loaded?: boolean;
    arrived?: boolean;
  }[];
  customer?: string;
  delivery_date?: string;
  status?: string;
  sequence?: number;
  team?: string;
  ordered_stems?: number;
  harvested_stems?: number;
  received_stems?: number;
  packed_stems?: number;
  pick_list?: string | null;
  items?: RawLine[];
};

const n = (v: unknown) => Number(v ?? 0) || 0;

export const karenSeaFreightApi = {
  async orders(): Promise<SeaFreightOrder[]> {
    const res = await api<{ message?: { orders?: RawOrder[] } }>({
      method: "GET",
      url: "/api/method/upande_packhouse.api.sea_freight.orders",
    });
    return (res.message?.orders ?? []).map((o) => ({
      name: String(o.name ?? ""),
      orderName: String(o.order_name ?? ""),
      harvestDone: !!o.harvest_done,
      received: !!o.received,
      pickLists: (o.pick_lists ?? []).map(String),
      buckets: (o.buckets ?? []).map((b) => ({
        bucket: String(b.bucket ?? ""),
        itemCode: String(b.item_code ?? ""),
        salesOrderItem: String(b.sales_order_item ?? ""),
        stems: n(b.stems),
        greenhouse: String(b.greenhouse ?? ""),
        farm: String(b.farm ?? ""),
        hub: String(b.hub ?? ""),
        remote: !!b.remote,
        loaded: !!b.loaded,
        arrived: !!b.arrived,
      })),
      customer: String(o.customer ?? ""),
      deliveryDate: String(o.delivery_date ?? ""),
      sequence: Number(o.sequence ?? 0),
      team: String(o.team ?? ""),
      status: String(o.status ?? ""),
      orderedStems: n(o.ordered_stems),
      harvestedStems: n(o.harvested_stems),
      receivedStems: n(o.received_stems),
      packedStems: n(o.packed_stems),
      pickList: o.pick_list ? String(o.pick_list) : null,
      items: (o.items ?? []).map((l) => ({
        name: String(l.name ?? ""),
        itemCode: String(l.item_code ?? ""),
        itemName: String(l.item_name ?? l.item_code ?? ""),
        stemLength: String(l.stem_length ?? ""),
        orderedStems: n(l.ordered_stems),
        harvestedStems: n(l.harvested_stems),
        receivedStems: n(l.received_stems),
      })),
    }));
  },

  /** A sea freight bucket at the packhouse, as a grader or dipper sees it. */
  async gradingBucket(bucketId: string): Promise<SeaFreightGradingBucket> {
    const res = await api<{ message: SeaFreightGradingBucket }>({
      method: "GET",
      url: "/api/method/upande_packhouse.api.sea_freight.grading_bucket",
      params: { bucket_id: bucketId },
    });
    return res.message;
  },

  /** Step 6: the bucket issued by scan to the grading team that grades it. */
  async issueBucket(
    bucketId: string,
    team: string,
  ): Promise<SeaFreightGradingBucket> {
    const res = await api<{ message: SeaFreightGradingBucket }>({
      method: "POST",
      url: "/api/method/upande_packhouse.api.sea_freight.issue_bucket",
      data: { bucket_id: bucketId, team },
    });
    return res.message;
  },

  /** One bunch graded from the bucket, at the order line's length. */
  async gradeBunch(
    bucketId: string,
    bunchId: string,
  ): Promise<SeaFreightGradingBucket> {
    const res = await api<{ message: SeaFreightGradingBucket }>({
      method: "POST",
      url: "/api/method/upande_packhouse.api.sea_freight.grade_bunch",
      data: { bucket_id: bucketId, bunch_id: bunchId },
    });
    return res.message;
  },

  /** What a scanned bunch or bucket is for, before it is dipped. */
  async dipLookup(
    code: string,
  ): Promise<SeaFreightGradingBucket & { covers: SeaFreightGradedBunch[] }> {
    const res = await api<{
      message: SeaFreightGradingBucket & { covers: SeaFreightGradedBunch[] };
    }>({
      method: "GET",
      url: "/api/method/upande_packhouse.api.sea_freight.dip_lookup",
      params: { code },
    });
    return res.message;
  },

  /** The scanned bunch, or every bunch of the scanned bucket, dipped; its line and variety confirmed. */
  async dip(
    code: string,
    soItem: string,
    variety: string,
  ): Promise<{ dipped: string[] }> {
    const res = await api<{ message: { dipped: string[] } }>({
      method: "POST",
      url: "/api/method/upande_packhouse.api.sea_freight.dip",
      data: { code, sales_order_item: soItem, variety },
    });
    return res.message;
  },

  /** Take the order in from its scanned buckets: builds its pick lists, issued and ready to pack. */
  async receive(
    salesOrder: string,
    buckets: string[],
  ): Promise<{ pickLists: string[] }> {
    const res = await api<{ message?: { pick_lists?: string[] } }>({
      method: "POST",
      url: "/api/method/upande_packhouse.api.sea_freight.receive",
      data: { sales_order: salesOrder, buckets },
    });
    return { pickLists: (res.message?.pick_lists ?? []).map(String) };
  },

  /** The pick lists and sales orders of open sea freight orders: the Sea Freight banner on every screen after packing. */
  async marks(): Promise<{ pickLists: string[]; salesOrders: string[] }> {
    const res = await api<{
      message?: { pick_lists?: string[]; sales_orders?: string[] };
    }>({
      method: "GET",
      url: "/api/method/upande_packhouse.api.sea_freight.marks",
    });
    return {
      pickLists: (res.message?.pick_lists ?? []).map(String),
      salesOrders: (res.message?.sales_orders ?? []).map(String),
    };
  },

  /** Pick lists of open sea freight orders, for the Packing screen's banner. */
  async pickLists(): Promise<string[]> {
    const res = await api<{ message?: string[] }>({
      method: "GET",
      url: "/api/method/upande_packhouse.api.sea_freight.pick_lists",
    });
    return (res.message ?? []).map(String);
  },
};
