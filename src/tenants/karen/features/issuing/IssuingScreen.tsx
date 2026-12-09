import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Card, Alert } from '@/src/core/ui/Card';
import { Button } from '@/src/core/ui/Button';
import { Dropdown } from '@/src/core/ui/Dropdown';
import { DateSelector } from '@/src/core/ui/DateSelector';
import { tomorrowISO } from '@/src/core/date';
import { ItemGroupFilter } from '@/src/core/ui/ItemGroupFilter';
import { ScanField, type ScanFieldHandle } from '@/src/core/scanning/ScanField';
import { focusWhenReady } from '@/src/core/scanning/focus';
import { useToast } from '@/src/core/ui/Toast';
import { audio } from '@/src/core/audio';
import { showDialog } from '@/src/core/ui/DialogHost';
import {
  useKarenIssuingStore,
  type PackingItem,
} from '@/src/tenants/karen/state/karen-issuing-store';
import { useKarenTeamsStore } from '@/src/tenants/karen/state/karen-teams-store';
import { ReplacePicker } from './ReplacePicker';
import { NotFoundReportCard } from './NotFoundReport';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

export function KarenIssuingScreen() {
  const scanRef = useRef<ScanFieldHandle>(null);
  const {
    ordersLoading,
    availableOrders,
    selectedDate,
    selectedItemGroup,
    selectedTeam,
    packingLoading,
    selectedOpl,
    packingItems,
    submitting,
    lastOutcome,
    loadOrders,
    setDate,
    setItemGroup,
    setTeam,
    selectOrder,
    submitScan,
    replace,
    openReplace,
    closeReplace,
    confirmReplace,
    issuedOfflineInfo,
    markIssuedOffline,
    markNotFound,
    arriving,
    markArrived,
    reset,
  } = useKarenIssuingStore();
  const { showSuccess, showError } = useToast();
  const canonicalTeams = useKarenTeamsStore((s) => s.teams);
  const loadTeams = useKarenTeamsStore((s) => s.load);
  // every visit: the station's own teams
  useFocusEffect(
    useCallback(() => {
      loadTeams();
    }, [loadTeams]),
  );
  // another date: the teams the server has for the station now (also the first read)
  useEffect(() => {
    loadTeams();
  }, [selectedDate, loadTeams]);
  // an explicit reload: the orders and the teams again
  const reloadOrders = useCallback(async () => {
    await Promise.all([loadOrders(), loadTeams()]);
  }, [loadOrders, loadTeams]);

  useEffect(() => {
    loadOrders();
    return () => reset();
  }, [loadOrders, reset]);

  // Issued buckets drop off the scan list; progress tracks against the total.
  const unissuedItems = useMemo(
    () => packingItems.filter((it) => !it.isIssued),
    [packingItems],
  );
  const issuedItems = useMemo(() => packingItems.filter((it) => it.isIssued), [packingItems]);
  const [showIssued, setShowIssued] = useState(false);
  const unissuedCount = unissuedItems.length;
  const issuedCount = packingItems.length - unissuedCount;
  const issueProgress = packingItems.length > 0 ? issuedCount / packingItems.length : 0;

  // Team this order's buckets should be issued to (from the OPL's custom_team).
  const orderTeam = useMemo(() => {
    const teams = [
      ...new Set(packingItems.map((it) => it.team).filter((t) => t && t !== 'Unassigned')),
    ];
    return teams.join(', ');
  }, [packingItems]);

  useFocusEffect(
    useCallback(() => {
      if (selectedOpl && unissuedCount > 0) focusWhenReady(scanRef);
    }, [selectedOpl, unissuedCount]),
  );

  // Item groups present across the ready orders, with how many orders each one
  // covers. Drives the filter chips above the order picker.
  const itemGroups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of availableOrders) {
      for (const g of o.itemGroups) counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [availableOrders]);

  // Canonical team list (Packing Teams doctype), with how many of today's
  // ready orders each one covers -- a team with none today still shows up
  // as a choice (count 0), rather than only ever offering whatever team
  // strings happened to appear on already-loaded orders.
  const teamOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of availableOrders) {
      for (const t of o.teams) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return canonicalTeams.map((name) => ({ name, count: counts.get(name) ?? 0 }));
  }, [canonicalTeams, availableOrders]);

  const filteredOrders = useMemo(
    () =>
      availableOrders.filter(
        (o) =>
          (!selectedItemGroup || o.itemGroups.includes(selectedItemGroup)) &&
          (!selectedTeam || o.teams.includes(selectedTeam)),
      ),
    [availableOrders, selectedItemGroup, selectedTeam],
  );

  // Label shows customer + variety + stem length per OPL, per the packhouse
  // spec — operators pick the specific pick list, not a merged sale order.
  // Listed in schedule order (the server's: every team's #1, then #2 …); each shows
  // its place, and the team's next order to issue says so.
  const doneOrders = availableOrders.filter((o) => o.issueDone).length;
  const orderOptions = filteredOrders.map((o) => {
    const varieties = (o.varietyLengths.length ? o.varietyLengths : o.varieties).join(', ');
    const parts: { text: string; bold?: boolean; semi?: boolean; color?: string }[] = [];
    if (o.qualityB) parts.push({ text: 'Quality B · ', bold: true, color: COLORS.warn });
    if (o.name) parts.push({ text: o.name, bold: true });
    if (varieties) parts.push(...(parts.length ? [{ text: ' · ' }] : []), { text: varieties, semi: true });
    return {
      label: parts.map((p) => p.text).join('') || o.oplName,
      parts,
      value: o.oplName,
      banner: o.progressive
        ? {
            text: `WAITING TRANSFER · ${o.progressive.ready}/${o.progressive.total} BOXES READY${o.progressive.waiting ? ` · ${o.progressive.waiting.toUpperCase()}` : ''}`,
            color: o.progressive.open ? '#B45309' : '#78716C',
          }
        : o.comingBuckets && !o.issueDone
          ? {
              text: `WAITING TRANSFER · ${o.comingBuckets} BKT${o.comingFrom.length ? ` FROM ${o.comingFrom.join(', ').toUpperCase()}` : ' ON THE WAY'}`,
              color: '#B45309',
            }
          : undefined,
      corner: o.qualityB
        ? 'QUALITY B'
        : o.schedule
          ? `${o.scheduleTeam || 'Team'} #${o.schedule}`
          : 'Not scheduled',
      subParts: [
        { text: o.oplName },
        ...(o.customer ? [{ text: ` · ${o.customer}` }] : []),
        ...(o.totalBuckets
          ? [
              { text: ' · ' },
              o.issuedPct >= 100
                ? { text: `100% issued (${o.issuedBuckets}/${o.totalBuckets} bkt)`, bold: true, color: COLORS.success }
                : { text: `${o.issuedPct}% issued (${o.issuedBuckets}/${o.totalBuckets} bkt)` },
            ]
          : []),
        ...(o.notFound
          ? [
              {
                text: ` · ${o.draft ? 'DRAFT · ' : ''}${o.notFound} not found · short ${o.shortPct}%`,
                bold: true,
                color: COLORS.danger,
              },
            ]
          : []),
      ],
    };
  });

  const waitingCount = useMemo(
    () => packingItems.filter((i) => i.waitingTransfer && !i.isIssued).length,
    [packingItems],
  );
  const selectedOplInfo = useMemo(
    () => availableOrders.find((o) => o.oplName === selectedOpl) ?? null,
    [availableOrders, selectedOpl],
  );

  // Quality B buckets from other farms are never shelved here: they are marked arrived, then issued by scan.
  const qualityB = !!selectedOplInfo?.qualityB;
  const onArrived = (bucket?: string) => {
    const what = bucket ? bucket.toUpperCase() : `${waitingCount} bucket${waitingCount === 1 ? '' : 's'}`;
    showDialog(
      `${what} arrived?`,
      undefined,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes',
          onPress: async () => {
            const res = await markArrived(bucket);
            if (res.ok) showSuccess(res.message);
            else showError(res.message);
          },
        },
      ],
      { name: 'checkmark-done-outline', tone: 'warn' },
    );
  };

  const onPickOrder = (next: string) => {
    if (!next || next === selectedOpl) return;
    selectOrder(next);
  };

  const onScan = async (raw: string) => {
    const before = packingItems;
    const outcome = await submitScan(raw);
    if (outcome.kind === 'success') {
      // A bucket holding more than the order needs: take the order's stems, the bucket goes back -- its own sound
      const it = before.find((i) => i.bucket.toLowerCase() === outcome.bucket.toLowerCase());
      const extra = it ? takePart(it) : null;
      if (!(it && extra)) showSuccess(`Issued ${outcome.bucket}`);
      if (it && extra) {
        audio.takePart();
        showDialog(
          `Take ${extra.take} stems only`,
          `${it.bucket.toUpperCase()} has ${extra.has} stems. This order needs ${extra.take}.\n` +
            `Take ${extra.take}. Put the bucket back${it.shelf ? ` on ${it.shelf}` : ''}.`,
          [{ text: 'OK' }],
          { name: 'alert-circle-outline', tone: 'warn' },
        );
      }
    } else {
      showError(outcome.message);
    }
    scanRef.current?.clear();
    focusWhenReady(scanRef);
  };

  return (
    <Screen title="Issue from Coldstore" onRefresh={reloadOrders}>
      <Card title="Sale order">
        <DateSelector
          value={selectedDate}
          onChange={setDate}
          label="Delivery date"
          maxDate={null}
          resetTo={tomorrowISO()}
          resetLabel="Tomorrow"
        />
        {itemGroups.length > 0 ? (
          <ItemGroupFilter
            groups={itemGroups}
            totalCount={availableOrders.length}
            selected={selectedItemGroup}
            onSelect={setItemGroup}
          />
        ) : null}
        {teamOptions.length > 0 ? (
          <ItemGroupFilter
            label="Team"
            groups={teamOptions}
            totalCount={availableOrders.length}
            selected={selectedTeam}
            onSelect={setTeam}
          />
        ) : null}
        <Dropdown
          label="Pick List"
          value={selectedOpl}
          options={orderOptions}
          hideScrollbar
          placeholder={ordersLoading ? 'Loading…' : 'Pick a pick list'}
          iconName="clipboard-text-outline"
          onChange={onPickOrder}
          disabled={ordersLoading || filteredOrders.length === 0}
        />
        <Text style={s.helper}>
          {ordersLoading
            ? 'Loading pick lists…'
            : availableOrders.length === 0
              ? 'No pick lists are ready to be issued.'
              : selectedItemGroup || selectedTeam
                ? `${filteredOrders.length} of ${availableOrders.length} pick list${availableOrders.length === 1 ? '' : 's'}${[selectedItemGroup, selectedTeam].filter(Boolean).length ? ' · ' + [selectedItemGroup, selectedTeam].filter(Boolean).join(' · ') : ''}`
                : `${availableOrders.length - doneOrders} pick list${availableOrders.length - doneOrders === 1 ? '' : 's'} to issue${doneOrders ? ` · ${doneOrders} fully issued` : ''}`}
        </Text>
        {!ordersLoading && availableOrders.length === 0 ? (
          <>
            <View style={{ height: spacing.sm }} />
            <Button label="Reload orders" variant="outline" onPress={reloadOrders} />
          </>
        ) : null}
      </Card>

      {selectedOpl ? (
        <Card
          title={`Packing list — ${selectedOplInfo?.customer || selectedOpl}`}
        >
          {selectedOplInfo ? (
            <Text style={s.helper}>
              <Text style={s.bold}>{selectedOplInfo.name}</Text> ·{' '}
              <Text style={s.semi}>
                {(selectedOplInfo.varietyLengths.length
                  ? selectedOplInfo.varietyLengths
                  : selectedOplInfo.varieties
                ).join(', ') || '—'}
              </Text>
              {selectedOplInfo.totalBuckets ? (
                <>
                  {' · '}
                  <Text style={selectedOplInfo.issuedPct >= 100 ? s.issuedDone : undefined}>
                    {`${selectedOplInfo.issuedPct}% issued (${selectedOplInfo.issuedBuckets}/${selectedOplInfo.totalBuckets} bkt)`}
                  </Text>
                </>
              ) : null}
              {selectedOplInfo.qty ? ` · ${selectedOplInfo.qty} stems` : ''}
            </Text>
          ) : null}
          {packingLoading ? (
            <Text style={s.helper}>Loading packing list…</Text>
          ) : packingItems.length === 0 ? (
            <Text style={s.helper}>No buckets allocated to this pick list.</Text>
          ) : (
            <>
              {/* Waiting transfer: the order still has buckets coming from other farms. */}
              {selectedOplInfo?.progressive || waitingCount > 0 ? (
                <View style={s.waitingBanner}>
                  <Ionicons name="bus-outline" size={20} color="#fff" />
                  <View style={{ flex: 1 }}>
                    <Text style={s.waitingTitle}>WAITING TRANSFER</Text>
                    <Text style={s.waitingText}>
                      {[
                        selectedOplInfo?.progressive
                          ? `${selectedOplInfo.progressive.ready}/${selectedOplInfo.progressive.total} boxes ready${selectedOplInfo.progressive.waiting ? ` · ${selectedOplInfo.progressive.waiting}` : ''}`
                          : '',
                        waitingCount ? `${waitingCount} bucket${waitingCount === 1 ? '' : 's'} on the way` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  {qualityB && waitingCount > 0 ? (
                    <Button
                      label="All Arrived"
                      size="sm"
                      variant="outline"
                      onPress={() => onArrived()}
                      disabled={arriving}
                      style={s.arrivedAll}
                    />
                  ) : null}
                </View>
              ) : null}

              {/* Which team to hand this order's buckets to. */}
              {orderTeam ? (
                <View style={s.teamBanner}>
                  <Text style={s.teamLabel}>ISSUE TO TEAM</Text>
                  <Text style={s.teamValue}>{orderTeam}</Text>
                </View>
              ) : null}

              {/* Issuing progress across all buckets in the order. */}
              <View style={s.progressHead}>
                <Text style={s.progressText}>
                  {issuedCount} of {packingItems.length} issued
                </Text>
                <Text style={s.progressPct}>{Math.round(issueProgress * 100)}%</Text>
              </View>
              <View style={s.progressTrack}>
                <View style={[s.progressFill, { width: `${issueProgress * 100}%` }]} />
              </View>
              <View style={{ height: spacing.sm }} />

              {unissuedCount === 0 ? (
                <Text style={s.helper}>All buckets issued for this order.</Text>
              ) : (
                <>
                  <ScrollView
                    style={s.packingScroll}
                    showsVerticalScrollIndicator={false}
                    nestedScrollEnabled
                  >
                    {unissuedItems.map((item) => (
                      <PackingRow
                        key={`${item.oplName}-${item.bucket}`}
                        item={item}
                        onReplace={() => openReplace(item)}
                        onArrived={qualityB && item.waitingTransfer && !arriving ? () => onArrived(item.bucket) : undefined}
                      />
                    ))}
                  </ScrollView>
                </>
              )}

              {/* Summary of buckets already issued (collapsible). */}
              {issuedCount > 0 ? (
                <>
                  <Pressable
                    style={s.issuedHeader}
                    onPress={() => setShowIssued((v) => !v)}
                    hitSlop={6}
                  >
                    <Text style={s.issuedHeaderText}>Issued ({issuedCount})</Text>
                    <Text style={s.issuedToggle}>{showIssued ? 'Hide ▲' : 'Show ▼'}</Text>
                  </Pressable>
                  {showIssued ? (
                    <ScrollView
                      style={s.packingScroll}
                      showsVerticalScrollIndicator={false}
                      nestedScrollEnabled
                    >
                      {issuedItems.map((item) => (
                        <PackingRow key={`issued-${item.oplName}-${item.bucket}`} item={item} />
                      ))}
                    </ScrollView>
                  ) : null}
                </>
              ) : null}
            </>
          )}
        </Card>
      ) : null}

      {selectedOpl ? (
        <Card title="Scan bucket">
          <ScanField
            ref={scanRef}
            onScan={onScan}
            autoFocus={unissuedCount > 0 && !submitting}
            editable={unissuedCount > 0 && !submitting}
            placeholder={
              unissuedCount === 0
                ? 'All buckets issued for this order'
                : 'Scan bucket QR'
            }
          />
          {submitting ? <Text style={s.helper}>Submitting…</Text> : null}
        </Card>
      ) : null}

      {lastOutcome?.kind === 'error' ? (
        <Alert tone="danger">{lastOutcome.message}</Alert>
      ) : lastOutcome?.kind === 'success' ? (
        <Card title="Last issued">
          <Row label="Bucket" value={lastOutcome.bucket} />
          {lastOutcome.message ? <Row label="Server" value={lastOutcome.message} /> : null}
        </Card>
      ) : null}
      <ReplacePicker
        sheet={replace}
        onClose={closeReplace}
        onPick={(c, why, report) => {
          const old = replace?.item.bucket ?? '';
          const needed = Math.round(replace?.neededQty ?? (Number(replace?.item.qty) || 0));
          // A replacement cannot be undone here, so it is confirmed first.
          showDialog(
            'Replace this bucket?',
            `Are you sure you want to replace ${old.toUpperCase()} with ${c.bucket.toUpperCase()}${
              c.shelf ? ` (shelf ${c.shelf.toUpperCase()})` : ''
            }? Reason: ${why.toLowerCase()}.` +
              (c.remoteFarm ? `\n\nIt is at ${c.remoteFarm}: it comes on the next truck.` : '') +
              // more stems than the order needs: take the order's stems, the bucket goes back
              (needed > 0 && (c.availableQty ?? 0) > needed
                ? `\n\n${c.bucket.toUpperCase()} has ${Math.round(c.availableQty ?? 0)} stems. This order needs ${needed}. ` +
                  `Take ${needed}. Put the bucket back${c.shelf ? ` on ${c.shelf.toUpperCase()}` : ''}.`
                : ''),
            [
              { text: 'No', style: 'cancel' },
              {
                text: 'Yes',
                onPress: async () => {
                  const res = await confirmReplace(c.bucket, why, report);
                  if (res.ok) showSuccess(res.message);
                  else showError(res.message);
                },
              },
            ],
            { name: 'help-circle-outline', tone: 'warn' },
          );
        }}
        onCheckIssued={issuedOfflineInfo}
        onNotFound={(report) => {
          const b = (replace?.item.bucket ?? '').toUpperCase();
          showDialog(
            'Not found?',
            `${b} is marked not found. Complete the order short once the rest is issued.`,
            [
              { text: 'No', style: 'cancel' },
              {
                text: 'Mark not found',
                onPress: async () => {
                  const res = await markNotFound(report);
                  if (res.ok) showSuccess(res.message);
                },
              },
            ],
            { name: 'help-circle-outline', tone: 'warn' },
          );
        }}
        onMarkIssued={(line, report) => {
          const bucket = (replace?.item.bucket ?? '').toUpperCase();
          showDialog(
            'Mark as issued?',
            `Are you sure ${bucket} was issued offline to ${line || 'this line'}? It is marked issued for this order and nothing is replaced.`,
            [
              { text: 'No', style: 'cancel' },
              {
                text: 'Yes',
                onPress: async () => {
                  const res = await markIssuedOffline(report);
                  if (res.ok) showSuccess(res.message);
                  else showError(res.message);
                },
              },
            ],
            { name: 'help-circle-outline', tone: 'warn' },
          );
        }}
      />
    </Screen>
  );
}

/** A bucket holding more stems than the order takes: {take, has}, else null. */
function takePart(item: PackingItem): { take: number; has: number } | null {
  const take = Math.round(Number(item.qty) || 0);
  const has = Math.round(item.bucketStems ?? 0);
  return take > 0 && has > take ? { take, has } : null;
}

function PackingRow({
  item,
  onReplace,
  onArrived,
}: {
  item: PackingItem;
  onReplace?: () => void;
  onArrived?: () => void;
}) {
  const done = item.isIssued;
  const stems = Math.round(Number(item.qty) || 0);
  const stem = (item.stemLength || '').trim();
  const meta = [item.variety, stem ? (/^\d+(\.\d+)?$/.test(stem) ? `${stem}cm` : stem) : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={[s.packRow, done && s.packRowDone]}>
      {/* Shelf on the left (what they look for in the cold room), the bucket and
          its stems on the right; each id with its small word label under it. */}
      <View style={s.idRow}>
        <View style={s.idCol}>
          <Text style={[s.idValue, done && s.packBucketDone]} numberOfLines={1}>
            {(item.shelf || 'none').toUpperCase()}
          </Text>
          <Text style={s.idWord}>SHELF</Text>
        </View>
        <View style={[s.idCol, s.idColRight]}>
          <Text style={[s.idValue, done && s.packBucketDone]} numberOfLines={1}>
            {(item.bucket || '—').toUpperCase()} ({stems})
          </Text>
          <Text style={s.idWord}>BUCKET</Text>
        </View>
      </View>
      {/* Variety and stem length, with the tags and Info on the same line. */}
      <View style={s.metaRow}>
        <Text style={s.packMeta} numberOfLines={1}>
          {meta || '—'}
        </Text>
        {done ? (
          <View style={s.tagDone}>
            <Text style={s.tagDoneText}>ISSUED</Text>
          </View>
        ) : item.notFound ? (
          // Marked not found at its farm: never coming -- replace it or complete short.
          <View style={s.tagNotFound}>
            <Text style={s.tagNotFoundText}>{item.rejected ? 'REJECTED' : 'NOT FOUND'}</Text>
          </View>
        ) : item.boxWaiting && !item.waitingTransfer ? (
          // Progressive Issuing: its box is not complete yet -- issued once it is.
          <View style={s.tagMixed}>
            <Text style={s.tagMixedText} numberOfLines={1}>
              BOX WAITING · {item.boxWaiting.toUpperCase()}
            </Text>
          </View>
        ) : item.waitingTransfer ? (
          // Allocated at a remote farm: on its way, issued once it is shelved here.
          <View style={s.tagMixed}>
            <Text style={s.tagMixedText} numberOfLines={1}>
              WAITING · {item.waitingTransfer.toUpperCase()}
            </Text>
          </View>
        ) : item.mixed ? (
          <View style={s.tagMixed}>
            <Text style={s.tagMixedText}>MIXED</Text>
          </View>
        ) : null}
        {!done && onArrived ? (
          <Pressable onPress={onArrived} hitSlop={8} style={s.arrivedBtn} accessibilityRole="button">
            <Ionicons name="checkmark-done-outline" size={14} color="#fff" />
            <Text style={s.arrivedText}>Arrived</Text>
          </Pressable>
        ) : null}
        {!done && onReplace ? (
          <Pressable onPress={onReplace} hitSlop={8} style={s.infoBtn} accessibilityRole="button">
            <Ionicons
              name={item.notFound ? 'swap-horizontal-outline' : 'information-circle-outline'}
              size={14}
              color={COLORS.text}
            />
            <Text style={s.infoLink}>{item.notFound ? 'Replace' : 'Info'}</Text>
          </Pressable>
        ) : null}
      </View>
      {!done && takePart(item) ? (
        <Text style={s.takePart}>
          Take {takePart(item)!.take} of {takePart(item)!.has} stems
        </Text>
      ) : null}
      {/* Reported not found (at its farm or here), or replacing one: where, who, when, the shelf photo */}
      {item.notFoundReport ? <NotFoundReportCard report={item.notFoundReport} /> : null}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{value || '—'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  bold: { fontFamily: fontFamily.bold },
  takePart: { fontFamily: fontFamily.bold, fontSize: fontSize.xs, color: COLORS.warn, marginTop: 4 },
  semi: { fontFamily: fontFamily.semiBold },
  issuedDone: { fontFamily: fontFamily.bold, color: COLORS.success },
  helper: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.xs,
    color: COLORS.textMuted,
    marginTop: spacing.xs,
  },
  packingScroll: { maxHeight: 320 },

  waitingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#B45309',
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  arrivedAll: { backgroundColor: '#fff', borderColor: '#fff' },
  arrivedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.text,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  arrivedText: { fontFamily: fontFamily.bold, fontSize: 11, color: '#fff' },
  waitingTitle: { fontFamily: fontFamily.bold, fontSize: 11, color: '#fff', letterSpacing: 0.6 },
  waitingText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: '#fff' },
  teamBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  teamLabel: {
    fontFamily: fontFamily.bold,
    fontSize: 10,
    color: 'rgba(255,255,255,0.7)',
    letterSpacing: 0.6,
  },
  teamValue: { fontFamily: fontFamily.bold, fontSize: fontSize.md, color: '#fff' },

  progressHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  progressPct: { fontFamily: fontFamily.bold, fontSize: fontSize.xs, color: COLORS.textSecondary },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.border,
    overflow: 'hidden',
    marginTop: 6,
  },
  progressFill: { height: '100%', backgroundColor: '#16a34a', borderRadius: 4 },

  issuedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  issuedHeaderText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.textSecondary },
  issuedToggle: { fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.primary },

  packRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    gap: 4,
  },
  packRowDone: { opacity: 0.55 },
  idRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  idCol: { flexShrink: 1, minWidth: 0 },
  idColRight: { marginLeft: 'auto', alignItems: 'flex-end' },
  // Shelf and bucket ids: same size, upper case, each over a small word label.
  idValue: { fontFamily: fontFamily.bold, fontSize: fontSize.md, color: COLORS.text },
  idWord: { fontFamily: fontFamily.medium, fontSize: 9, color: COLORS.textMuted, letterSpacing: 0.4 },
  packBucketDone: { textDecorationLine: 'line-through' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  packMeta: {
    flex: 1,
    minWidth: 0,
    fontFamily: fontFamily.medium,
    fontSize: fontSize.sm,
    color: COLORS.textSecondary,
  },

  infoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.sm,
    minHeight: 24,
  },
  infoLink: { fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.text },
  tagDone: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#dcfce7',
  },
  tagDoneText: {
    fontFamily: fontFamily.bold,
    fontSize: 9,
    color: '#166534',
    letterSpacing: 0.4,
  },
  tagNotFound: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#fee2e2',
  },
  tagNotFoundText: {
    fontFamily: fontFamily.bold,
    fontSize: 9,
    color: '#991b1b',
    letterSpacing: 0.4,
  },
  tagMixed: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#fef3c7',
  },
  tagMixedText: {
    fontFamily: fontFamily.bold,
    fontSize: 9,
    color: '#92400e',
    letterSpacing: 0.4,
  },

  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  rowLabel: {
    fontFamily: fontFamily.medium,
    fontSize: fontSize.xs,
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  rowValue: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.sm,
    color: COLORS.text,
    flexShrink: 1,
    textAlign: 'right',
  },
});
