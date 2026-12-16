import { useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Screen } from '@/src/core/ui/Screen';
import { Card } from '@/src/core/ui/Card';
import { DateSelector } from '@/src/core/ui/DateSelector';
import { ItemGroupFilter } from '@/src/core/ui/ItemGroupFilter';
import { tomorrowISO } from '@/src/core/date';
import {
  useKarenSchedulerStore,
  FLOW,
  STAGES,
  type FlowStage,
  type OrderReadiness,
  type SchedulerOrder,
} from '@/src/tenants/karen/state/karen-scheduler-store';
import { useKarenTeamsStore } from '@/src/tenants/karen/state/karen-teams-store';
import { COLORS, borderRadius, fontFamily, fontSize, spacing } from '@/src/core/theme';

// Stage → colour, matching the bucket-logistics dashboard.
const STAGE_COLOR: Record<string, string> = {
  'Awaiting Transfer': '#b45309',
  'Loaded in Trolley': '#0891b2',
  'In Transit': '#7c3aed',
  Shelved: '#0369a1',
  'Ready for Packing': '#ca8a04',
  Issued: '#16a34a',
};
const STAGE_SHORT: Record<string, string> = {
  'Awaiting Transfer': 'Awaiting',
  'Loaded in Trolley': 'Trolley',
  'In Transit': 'Transit',
  Shelved: 'Shelved',
  'Ready for Packing': 'Ready',
  Issued: 'Issued',
};

const FLOW_COLOR: Record<FlowStage, string> = {
  farm: '#b45309',
  transit: '#7c3aed',
  sales_farm: '#0369a1',
  issued: '#16a34a',
  packed: '#15803d',
};

function flowCount(r: OrderReadiness, st: FlowStage): number | null {
  const b = r.buckets;
  if (st === 'farm') return b.farm + b.trolley;
  if (st === 'transit') return b.transit + b.arrived;
  if (st === 'sales_farm') return b.here;
  if (st === 'issued') return b.issued;
  return null;
}

/** Farm → Transit → At the sales farm → Issued → Packed; the order's current stage filled. */
function StageFlow({ r, salesFarm }: { r: OrderReadiness; salesFarm: string }) {
  const at = r.stage ? FLOW.indexOf(r.stage) : -1;
  return (
    <View style={s.flow}>
      {FLOW.map((st, i) => {
        const n = flowCount(r, st);
        const current = i === at;
        const color = current && st === 'sales_farm' && r.ready ? '#16a34a' : FLOW_COLOR[st];
        const label = st === 'farm' ? 'Farm' : st === 'transit' ? 'Transit' : st === 'sales_farm' ? salesFarm || 'Sales farm' : st === 'issued' ? 'Issued' : 'Packed';
        return (
          <View
            key={st}
            style={[
              s.step,
              current ? { backgroundColor: color, borderColor: color } : i < at ? { borderColor: color } : null,
            ]}
          >
            <Text style={[s.stepCount, current ? s.stepOn : i < at ? { color } : null]}>
              {n === null ? (st === 'packed' && current ? '✓' : '·') : n}
            </Text>
            <Text style={[s.stepLabel, current ? s.stepOn : null]} numberOfLines={1}>
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function KarenSchedulerScreen() {
  const { loading, error, date, orders, load, setDate } = useKarenSchedulerStore();
  const teams = useKarenTeamsStore((s) => s.teams);
  const loadTeams = useKarenTeamsStore((s) => s.load);
  // every visit: the station's own teams
  useFocusEffect(
    useCallback(() => {
      loadTeams();
    }, [loadTeams]),
  );
  const [query, setQuery] = useState('');
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadTeams();
  }, [loadTeams]);

  // Canonical team list (Packing Teams doctype), each showing how many of
  // TODAY's orders carry it -- a team with none today still shows up (0),
  // matching Packing/Issuing's own team filter chips.
  const teamOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of orders) {
      if (o.team) counts.set(o.team, (counts.get(o.team) || 0) + 1);
    }
    return teams.map((t) => ({ name: t, count: counts.get(t) || 0 }));
  }, [teams, orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (selectedTeam && o.team !== selectedTeam) return false;
      if (!q) return true;
      return [o.customer, o.orderName, o.salesOrder, o.team].some((v) =>
        (v || '').toLowerCase().includes(q),
      );
    });
  }, [orders, query, selectedTeam]);

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  // A day can hold 200+ orders: a plain scroll view drew every card at once and
  // ran low-memory phones out of memory ("keeps stopping"). The list only draws
  // what is on screen.
  const header = (
    <>
      <Card title="Delivery day">
        <DateSelector
          value={date}
          onChange={setDate}
          label="Delivery date"
          maxDate={null}
          resetTo={tomorrowISO()}
          resetLabel="Tomorrow"
        />
        <TextInput
          style={s.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Search customer, order, sales order, team"
          placeholderTextColor={COLORS.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
        <Text style={s.helper}>
          {loading
            ? 'Loading…'
            : query.trim() || selectedTeam
              ? `${filtered.length} of ${orders.length} order${orders.length === 1 ? '' : 's'} match`
              : `${orders.length} order${orders.length === 1 ? '' : 's'} · in processing order`}
        </Text>
        {error ? <Text style={s.err}>{error}</Text> : null}
      </Card>

      {teamOptions.length > 0 ? (
        <Card>
          <ItemGroupFilter
            label="Team"
            groups={teamOptions}
            totalCount={orders.length}
            selected={selectedTeam}
            onSelect={setSelectedTeam}
          />
        </Card>
      ) : null}

    </>
  );

  return (
    <Screen title="Scheduler" scroll={false}>
      <FlatList
        data={filtered}
        keyExtractor={(o) => o.oplName}
        renderItem={({ item }) => <OrderRow order={item} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? undefined : orders.length === 0 ? (
            error ? undefined : (
              <Card><Text style={s.helper}>No orders for this delivery date.</Text></Card>
            )
          ) : (
            <Card><Text style={s.helper}>No orders match “{query.trim()}”.</Text></Card>
          )
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.text} colors={[COLORS.text]} />
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
      />
    </Screen>
  );
}

const OrderRow = memo(function OrderRow({ order }: { order: SchedulerOrder }) {
  const badges = STAGES.filter((st) => (order.stages[st] || 0) > 0);
  // Where its stock is, as the Scheduler ranks it (the server's answer; bucket stages
  // when an older server sends none).
  const atHub =
    !order.packed &&
    (order.where
      ? order.where === 'hub'
      : order.buckets > 0 &&
        !order.stages['Awaiting Transfer'] &&
        !order.stages['Loaded in Trolley'] &&
        !order.stages['In Transit']);
  const atFarm = !order.packed && order.where === 'remote';
  const r = order.readiness;
  const detail = r
    ? ([
        ['Trolley', r.buckets.trolley, FLOW_COLOR.farm],
        ['Arrived', r.buckets.arrived, FLOW_COLOR.transit],
        ['Not found', r.buckets.not_found, '#dc2626'],
      ] as const).filter(([, n]) => n > 0)
    : [];

  return (
    <View style={s.row}>
      <View style={s.left}>
        {order.scheduleNumber ? (
          <Text style={s.seq}>{order.scheduleNumber}</Text>
        ) : (
          <Text style={s.seqNone}>—</Text>
        )}
      </View>

      <View style={s.body}>
        <View style={s.titleLine}>
          <Text style={s.customer} numberOfLines={1}>{order.customer || '—'}</Text>
          {order.packed ? <Text style={s.packed}>packed</Text> : null}
          {r && r.total > 0 && !order.packed ? (
            <View style={[s.hub, r.ready ? s.ready : r.atSalesFarm < r.total ? s.farm : null]}>
              <Text style={[s.hubText, r.ready ? s.readyText : r.atSalesFarm < r.total ? s.farmText : null]}>
                {r.atSalesFarm}/{r.total} at {order.salesFarm || 'sales farm'}
              </Text>
            </View>
          ) : r ? null : atHub ? (
            <View style={s.hub}>
              <Text style={s.hubText}>At {order.salesFarm || 'sales farm'}</Text>
            </View>
          ) : atFarm ? (
            <View style={[s.hub, s.farm]}>
              <Text style={[s.hubText, s.farmText]}>At farm</Text>
            </View>
          ) : null}
        </View>
        <Text style={s.orderName} numberOfLines={1}>{order.orderName}</Text>
        {order.team ? <Text style={s.sub} numberOfLines={1}>{order.team}</Text> : null}

        {order.specs.length > 0 ? (
          <View style={s.specs}>
            {order.specs.map((sp, i) => (
              <View key={`${sp.spec}-${i}`} style={s.specRow}>
                <Text style={s.specText} numberOfLines={1}>
                  {sp.spec || sp.variety}
                </Text>
                {sp.length ? <Text style={s.specLen}>{sp.length}</Text> : null}
                <Text style={s.specBoxes}>{sp.boxes} {sp.boxes === 1 ? 'box' : 'boxes'}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {r ? (
          <>
            <StageFlow r={r} salesFarm={order.salesFarm || ''} />
            {r.boxes || detail.length ? (
              <View style={s.badges}>
                {r.boxes ? (
                  <View style={[s.badge, { backgroundColor: r.boxes.open ? '#B45309' : '#78716C' }]}>
                    <Text style={s.badgeText}>
                      {r.boxes.ready}/{r.boxes.total} boxes ready
                    </Text>
                  </View>
                ) : null}
                {detail.map(([label, n, color]) => (
                  <View key={label} style={[s.badge, { backgroundColor: color }]}>
                    <Text style={s.badgeText}>{label} {n}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : (
        <View style={s.badges}>
          {badges.length === 0 ? (
            <Text style={s.sub}>No buckets allocated</Text>
          ) : (
            badges.map((st) => (
              <View key={st} style={[s.badge, { backgroundColor: STAGE_COLOR[st] }]}>
                <Text style={s.badgeText}>{STAGE_SHORT[st]} {order.stages[st]}</Text>
              </View>
            ))
          )}
        </View>
        )}

        <View style={s.statChips}>
          <Stat label="stems" value={order.totalStems.toLocaleString()} />
          <Stat label="boxes" value={String(order.boxes)} />
          <Stat label="stems/box" value={order.packrate ? String(order.packrate) : '—'} />
          <Stat label="buckets" value={String(order.buckets)} />
          <Stat label="issuing" value={`${order.issuingPct}%`} />
        </View>
      </View>
    </View>
  );
});

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  helper: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, marginTop: spacing.xs },
  err: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: '#dc2626', marginTop: spacing.xs },
  search: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginTop: spacing.sm,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  left: { alignItems: 'center', justifyContent: 'center', width: 32, alignSelf: 'stretch' },
  seq: {
    fontFamily: fontFamily.bold,
    fontSize: fontSize.lg,
    color: COLORS.primary,
  },
  seqNone: { fontFamily: fontFamily.bold, fontSize: fontSize.md, color: COLORS.textMuted },

  body: { flex: 1, minWidth: 0 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  customer: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.sm, color: COLORS.text },
  orderName: { fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.textSecondary, marginTop: 1 },
  packed: { fontFamily: fontFamily.bold, fontSize: 10, color: '#16a34a' },
  hub: { backgroundColor: '#e3ecfd', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
  hubText: { fontFamily: fontFamily.bold, fontSize: 10, color: '#1d4ed8' },
  farm: { backgroundColor: '#fff3e0' },
  farmText: { color: '#9a5a00' },
  ready: { backgroundColor: '#dcfce7' },
  readyText: { color: '#15803d' },
  flow: { flexDirection: 'row', gap: 3, marginTop: 6 },
  step: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 2,
  },
  stepCount: { fontFamily: fontFamily.bold, fontSize: fontSize.xs, color: COLORS.textMuted },
  stepLabel: { fontFamily: fontFamily.medium, fontSize: 9, color: COLORS.textMuted },
  stepOn: { color: '#fff' },
  sub: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, marginTop: 1 },
  specs: { marginTop: 6, gap: 2 },
  specRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  specText: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.text },
  specLen: { fontFamily: fontFamily.semiBold, fontSize: 10, color: COLORS.primary },
  specBoxes: { fontFamily: fontFamily.medium, fontSize: 10, color: COLORS.textSecondary },

  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  badge: { borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
  badgeText: { fontFamily: fontFamily.bold, fontSize: 10, color: '#fff' },

  statChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: 8 },
  stat: { alignItems: 'flex-start' },
  statValue: { fontFamily: fontFamily.bold, fontSize: fontSize.sm, color: COLORS.text },
  statLabel: { fontFamily: fontFamily.regular, fontSize: 9, color: COLORS.textMuted, textTransform: 'uppercase', letterSpacing: 0.3 },
});
