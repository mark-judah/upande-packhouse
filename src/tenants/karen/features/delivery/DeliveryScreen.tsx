import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Card, Alert } from '@/src/core/ui/Card';
import { Button } from '@/src/core/ui/Button';
import { Dialog } from '@/src/core/ui/Dialog';
import { Skeleton } from '@/src/core/ui/Skeleton';
import { DateSelector } from '@/src/core/ui/DateSelector';
import { Segmented } from '@/src/core/ui/Segmented';
import { useUserStation } from '@/src/core/tenant/user-station';
import { tomorrowISO } from '@/src/core/date';
import { useToast } from '@/src/core/ui/Toast';
import { useKarenDeliveryStore, type DeliveryPoint } from '@/src/tenants/karen/state/karen-delivery-store';
import { COLORS, fontFamily, fontSize, spacing, borderRadius } from '@/src/core/theme';

const GREEN = '#16a34a';
const RED = '#dc2626';

const plural = (n: number) => `${n} box${n === 1 ? '' : 'es'}`;

/** Planned · Dispatched · Delivered of a delivery point or a customer, delivered green once it matches what left. */
function Counts({ planned, dispatched, delivered }: { planned: number; dispatched: number; delivered: number }) {
  const done = dispatched > 0 && delivered >= dispatched;
  const shortLeft = dispatched < planned;
  return (
    <>
      <Text style={s.tdNum}>{planned}</Text>
      <Text style={[s.tdNum, shortLeft && s.short]}>{dispatched}</Text>
      <View style={[s.boxTag, done && s.boxTagDone, delivered > 0 && !done && s.boxTagPart]}>
        <Text style={[s.boxTagText, delivered > 0 && s.boxTagTextAlt]}>{delivered}</Text>
      </View>
    </>
  );
}

export function KarenDeliveryScreen() {
  const {
    loading,
    saving,
    selectedDate,
    deliveryDate,
    location,
    locations,
    trucks,
    vehicle,
    error,
    setDate,
    setLocation,
    setVehicle,
    initLocation,
    load,
    deliver,
    reset,
  } = useKarenDeliveryStore();
  const { showSuccess, showError } = useToast();
  const { station } = useUserStation();
  const farm = station?.userFarm ?? '';

  useEffect(() => {
    initLocation(farm);
    return () => reset();
  }, [farm, initLocation, reset]);

  useFocusEffect(
    useCallback(() => {
      if (useKarenDeliveryStore.getState().location) load();
    }, [load]),
  );

  const truck = trucks.find((t) => t.vehicle === vehicle);
  const [ask, setAsk] = useState<{ point: DeliveryPoint; customer?: string; name?: string; boxes: number } | null>(
    null,
  );

  const doDeliver = async () => {
    if (!ask) return;
    const outcome = await deliver(ask.point.deliveryPoint, ask.customer);
    setAsk(null);
    if (outcome.kind === 'success') showSuccess(outcome.message);
    else showError(outcome.message);
  };

  return (
    <Screen title="Delivery" scroll={false} contentPadded={false}>
      <View style={s.body}>
        <Card style={s.compactCard}>
          {farm ? null : (
            <View style={s.locationRow}>
              <Segmented
                value={location || locations[0] || ''}
                options={locations.map((l) => ({ value: l, label: l }))}
                onChange={(v) => void setLocation(v)}
              />
            </View>
          )}
          <DateSelector
            value={selectedDate}
            onChange={(d) => {
              if (d !== selectedDate) setDate(d);
            }}
            label="Delivery date"
            compact
            showDate
            maxDate={null}
            resetTo={tomorrowISO()}
            resetLabel="Tomorrow"
          />
        </Card>

        {loading && trucks.length === 0 ? (
          <Card title="Truck" style={s.compactCard}>
            <View style={s.truckSkeletons}>
              <Skeleton height={40} radius={borderRadius.md} style={s.flex} />
              <Skeleton height={40} radius={borderRadius.md} style={s.flex} />
            </View>
          </Card>
        ) : null}

        {trucks.length > 0 ? (
          <Card title="Truck" style={s.compactCard}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.truckStrip}>
              {trucks.map((t) => {
                const active = t.vehicle === vehicle;
                const done = t.dispatchedBoxes > 0 && t.delivered >= t.dispatchedBoxes;
                return (
                  <TouchableOpacity
                    key={t.vehicle}
                    style={[s.truckRow, done && s.truckRowDone, active && (done ? s.truckRowDoneActive : s.truckRowActive)]}
                    onPress={() => setVehicle(t.vehicle)}
                    activeOpacity={0.8}
                  >
                    <MaterialCommunityIcons
                      name={done ? 'truck-check-outline' : 'truck-outline'}
                      size={22}
                      color={active ? '#fff' : done ? GREEN : COLORS.text}
                    />
                    <View style={s.truckText}>
                      <Text style={[s.truckName, active && s.truckTextActive]}>{t.vehicle}</Text>
                      <Text style={[s.truckSub, active && s.truckTextActive]}>
                        {t.dispatched ? `${t.delivered}/${t.dispatchedBoxes} delivered` : `${plural(t.planned)} planned`}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Card>
        ) : null}

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <Card style={s.listCard}>
          <View style={s.summaryRow}>
            {truck ? (
              <Text style={s.summary}>
                {truck.points.length} delivery point{truck.points.length === 1 ? '' : 's'}
                {truck.dispatched ? ` · seal ${truck.sealNumber || '—'}` : ' · not dispatched'}
              </Text>
            ) : loading ? (
              <Skeleton width="60%" height={18} />
            ) : (
              <Text style={s.summary}>No trucks</Text>
            )}
            {deliveryDate ? <Text style={s.date}>{deliveryDate}</Text> : null}
          </View>
          <View style={s.tableHead}>
            <Text style={[s.th, s.flex]}>Customer</Text>
            <Text style={s.thNum}>Planned</Text>
            <Text style={s.thNum}>Disp.</Text>
            <Text style={s.thNum}>Deliv.</Text>
          </View>
          <FlatList
            style={s.flex}
            showsVerticalScrollIndicator={false}
            data={truck?.points ?? []}
            keyExtractor={(p) => p.deliveryPoint || '-'}
            refreshControl={
              <RefreshControl refreshing={loading && !!truck} onRefresh={load} tintColor={COLORS.text} colors={[COLORS.text]} />
            }
            ListEmptyComponent={
              loading ? (
                <View>
                  {[0, 1, 2, 3].map((i) => (
                    <View key={i} style={s.row}>
                      <Skeleton width="60%" height={14} />
                    </View>
                  ))}
                </View>
              ) : undefined
            }
            renderItem={({ item: p }) => {
              const left = p.dispatched - p.delivered;
              return (
                <View style={s.point}>
                  <View style={s.pointHead}>
                    <MaterialCommunityIcons name="map-marker-outline" size={18} color={COLORS.text} />
                    <Text style={[s.pointName, s.flex]} numberOfLines={1}>
                      {p.deliveryPoint || '—'}
                    </Text>
                    <Counts planned={p.planned} dispatched={p.dispatched} delivered={p.delivered} />
                  </View>
                  {p.customers.map((c) => {
                    const cLeft = c.dispatched - c.delivered;
                    return (
                      <TouchableOpacity
                        key={c.customer || c.customerName}
                        style={s.row}
                        disabled={!truck?.dispatched || cLeft <= 0 || saving}
                        onPress={() => setAsk({ point: p, customer: c.customer, name: c.customerName, boxes: cLeft })}
                        activeOpacity={0.7}
                      >
                        <Text style={[s.customer, s.flex]} numberOfLines={1}>
                          {c.customerName || '—'}
                        </Text>
                        <Counts planned={c.planned} dispatched={c.dispatched} delivered={c.delivered} />
                      </TouchableOpacity>
                    );
                  })}
                  {truck?.dispatched && left > 0 ? (
                    <Button
                      label={`Deliver ${plural(left)}`}
                      size="sm"
                      onPress={() => setAsk({ point: p, boxes: left })}
                      disabled={saving}
                      style={s.deliverBtn}
                    />
                  ) : null}
                </View>
              );
            }}
          />
        </Card>
      </View>

      <Dialog
        visible={!!ask}
        onClose={() => setAsk(null)}
        busy={saving}
        icon={{ name: 'checkmark-done-outline', tone: 'warn' }}
        title={ask ? `Delivered ${plural(ask.boxes)} at ${ask.point.deliveryPoint}?` : ''}
        subtitle={ask ? [vehicle, ask.name].filter(Boolean).join(' · ') : ''}
        actions={
          <>
            <Button label="No" variant="outline" size="sm" onPress={() => setAsk(null)} disabled={saving} style={s.flex} />
            <Button label="Yes" onPress={doDeliver} loading={saving} size="sm" style={s.flex} />
          </>
        }
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  body: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
  compactCard: { paddingVertical: spacing.sm },
  listCard: { flex: 1, minHeight: 0, marginBottom: 0 },
  locationRow: { marginBottom: spacing.xs },
  truckSkeletons: { flexDirection: 'row', gap: spacing.sm },
  truckStrip: { gap: spacing.sm, flexGrow: 1 },
  truckRow: {
    flexGrow: 1,
    minWidth: 150,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
  },
  truckRowDone: { borderColor: GREEN },
  truckRowActive: { borderColor: COLORS.text, backgroundColor: COLORS.text },
  truckRowDoneActive: { borderColor: GREEN, backgroundColor: GREEN },
  truckText: { alignItems: 'flex-start' },
  truckTextActive: { color: '#fff' },
  truckName: { fontFamily: fontFamily.bold, fontSize: fontSize.md, color: COLORS.text },
  truckSub: { fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.textSecondary },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  summary: { fontFamily: fontFamily.bold, fontSize: fontSize.md, color: COLORS.text },
  date: { fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.textMuted },
  tableHead: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  th: { fontFamily: fontFamily.semiBold, fontSize: 10, color: COLORS.textMuted, textTransform: 'uppercase', letterSpacing: 0.3 },
  thNum: {
    width: 48,
    textAlign: 'right',
    fontFamily: fontFamily.semiBold,
    fontSize: 10,
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  point: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  pointHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  pointName: { fontFamily: fontFamily.bold, fontSize: fontSize.sm, color: COLORS.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingLeft: 24 },
  customer: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.textSecondary },
  tdNum: { width: 48, textAlign: 'right', fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.textSecondary },
  short: { color: RED },
  boxTag: {
    width: 48,
    alignItems: 'center',
    backgroundColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  boxTagDone: { backgroundColor: GREEN },
  boxTagPart: { backgroundColor: '#d97706' },
  boxTagText: { fontFamily: fontFamily.bold, fontSize: 11, color: COLORS.textSecondary },
  boxTagTextAlt: { color: '#fff' },
  deliverBtn: { marginTop: spacing.xs, marginLeft: 24 },
});
