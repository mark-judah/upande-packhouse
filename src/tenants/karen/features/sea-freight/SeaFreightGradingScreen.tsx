import { useCallback, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Screen } from "@/src/core/ui/Screen";
import { Button } from "@/src/core/ui/Button";
import { ProgressBar } from "@/src/core/ui/ProgressBar";
import { Segmented } from "@/src/core/ui/Segmented";
import { Dropdown } from "@/src/core/ui/Dropdown";
import { useToast } from "@/src/core/ui/Toast";
import { ScanField, type ScanFieldHandle } from "@/src/core/scanning/ScanField";
import { focusWhenReady } from "@/src/core/scanning/focus";
import {
  COLORS,
  borderRadius,
  fontFamily,
  fontSize,
  spacing,
} from "@/src/core/theme";
import { mapAxiosError } from "@/src/core/api/client";
import {
  karenSeaFreightApi,
  type SeaFreightGradedBunch,
  type SeaFreightGradingBucket,
} from "@/src/tenants/karen/api/karen-sea-freight-api";

type Mode = "issue" | "grade" | "dip";
type DipTarget = SeaFreightGradingBucket & {
  covers: SeaFreightGradedBunch[];
  code: string;
};

const fmt = (n: number) => Math.round(n).toLocaleString();

/** Sea freight at the packhouse. Issue: scan the bucket and issue it to a grading team. Grade: scan the bucket, then each bunch graded from it, at the
 *  order line's length. Dip: scan a bunch (or a bucket, for all its bunches), check its line and variety, and
 *  mark it dipped. Packing takes a sea freight bunch only once it is dipped. */
export function KarenSeaFreightGradingScreen() {
  const [mode, setMode] = useState<Mode>("issue");
  const [team, setTeam] = useState("");
  const [bucket, setBucket] = useState<SeaFreightGradingBucket | null>(null);
  const [dipTarget, setDipTarget] = useState<DipTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const scanRef = useRef<ScanFieldHandle>(null);
  const { showSuccess, showError } = useToast();
  const insets = useSafeAreaInsets();

  useFocusEffect(
    useCallback(() => {
      focusWhenReady(scanRef);
    }, []),
  );

  const switchMode = (m: Mode) => {
    setMode(m);
    setBucket(null);
    setDipTarget(null);
    focusWhenReady(scanRef);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      showError(mapAxiosError(err).message);
    } finally {
      setBusy(false);
      focusWhenReady(scanRef);
    }
  };

  const onScan = (raw: string) => {
    const code = (raw || "").trim();
    scanRef.current?.clear();
    if (!code) return;
    if (mode === "dip") {
      run(async () =>
        setDipTarget({ ...(await karenSeaFreightApi.dipLookup(code)), code }),
      );
      return;
    }
    if (mode === "issue" || !bucket) {
      run(async () => {
        const b = await karenSeaFreightApi.gradingBucket(code);
        setBucket(b);
        setTeam(
          b.team || b.plannedTeam || (b.teams.length === 1 ? b.teams[0] : ""),
        );
      });
      return;
    }
    run(async () => {
      const next = await karenSeaFreightApi.gradeBunch(bucket.bucket, code);
      setBucket(next);
      showSuccess(
        `Graded · ${fmt(next.gradedStems)} / ${fmt(next.stems)} stems`,
      );
    });
  };

  const confirmIssue = () => {
    if (!bucket || !team) return;
    run(async () => {
      const b = await karenSeaFreightApi.issueBucket(bucket.bucket, team);
      showSuccess(`${b.bucket} issued to ${b.team}`);
      setBucket(null);
    });
  };

  const confirmDip = () => {
    if (!dipTarget) return;
    run(async () => {
      const r = await karenSeaFreightApi.dip(
        dipTarget.code,
        dipTarget.soItem,
        dipTarget.variety,
      );
      showSuccess(
        `${r.dipped.length} bunch${r.dipped.length === 1 ? "" : "es"} dipped`,
      );
      setDipTarget(null);
    });
  };

  const scanLabel =
    mode === "dip"
      ? "Scan bunch or bucket"
      : mode === "issue"
        ? "Scan bucket to issue"
        : bucket
          ? "Scan bunch"
          : "Scan bucket";

  return (
    <Screen title="Sea Freight Grading" scroll={false} contentPadded={false}>
      <View style={s.pinned}>
        <Segmented
          value={mode}
          onChange={switchMode}
          options={[
            { value: "issue", label: "Issue" },
            { value: "grade", label: "Grade" },
            { value: "dip", label: "Dip" },
          ]}
        />
        <ScanField
          ref={scanRef}
          label={scanLabel}
          onScan={onScan}
          placeholder="Scan QR"
          editable={!busy}
        />
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          s.list,
          { paddingBottom: spacing.xxl + insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {mode === "issue" && bucket ? (
          <View style={s.card}>
            <Head b={bucket} />
            <Dropdown
              label="Grading team"
              value={team || null}
              options={bucket.teams.map((t) => ({ label: t, value: t }))}
              onChange={setTeam}
              searchable={false}
              disabled={bucket.issued}
            />
            <Button
              label={bucket.issued ? `Issued to ${bucket.team}` : "Issue"}
              iconLeft="arrow-forward-circle-outline"
              onPress={confirmIssue}
              loading={busy}
              disabled={bucket.issued || !team || !bucket.pickListMade}
            />
          </View>
        ) : null}
        {mode === "grade" && bucket ? (
          <View style={s.card}>
            <Head b={bucket} />
            <View style={s.lineHead}>
              <Text style={s.lineTitle}>Graded</Text>
              <Text
                style={s.lineQty}
              >{`${fmt(bucket.gradedStems)} / ${fmt(bucket.stems)} stems`}</Text>
            </View>
            <ProgressBar
              value={bucket.stems > 0 ? bucket.gradedStems / bucket.stems : 0}
            />
            <Bunches bunches={bucket.bunches} />
            <View style={{ marginTop: spacing.sm }}>
              <Button
                label="Next bucket"
                variant="outline"
                iconLeft="arrow-forward-outline"
                onPress={() => {
                  setBucket(null);
                  focusWhenReady(scanRef);
                }}
              />
            </View>
          </View>
        ) : null}
        {mode === "dip" && dipTarget ? (
          <View style={s.card}>
            <Head b={dipTarget} />
            <Bunches bunches={dipTarget.covers} />
            <View style={{ marginTop: spacing.sm }}>
              <Button
                label="Dipped"
                iconLeft="water-outline"
                onPress={confirmDip}
                loading={busy}
                disabled={dipTarget.covers.every((x) => x.dipped)}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

function Head({ b }: { b: SeaFreightGradingBucket }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={s.title}>{b.orderName || b.customer}</Text>
      <Text style={s.sub}>
        {[b.orderName ? b.customer : "", b.salesOrder]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      <View style={s.facts}>
        <Fact label="Variety" value={b.variety} />
        <Fact label="Length" value={b.stemLength} />
        <Fact label="Bucket" value={b.bucket} />
      </View>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.fact}>
      <Text style={s.factValue} numberOfLines={1}>
        {value || "—"}
      </Text>
      <Text style={s.factLabel}>{label}</Text>
    </View>
  );
}

function Bunches({ bunches }: { bunches: SeaFreightGradedBunch[] }) {
  if (!bunches.length) return null;
  return (
    <View style={s.bunches}>
      {bunches.map((x) => (
        <View key={x.bunch} style={s.bunch}>
          <Ionicons
            name={x.dipped ? "water" : "checkmark-circle"}
            size={18}
            color={x.dipped ? COLORS.success : COLORS.textMuted}
          />
          <Text
            style={s.bunchText}
          >{`${x.bunch} · ${fmt(x.stems)} stems${x.dipped ? " · dipped" : ""}`}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  pinned: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  title: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.md,
    color: COLORS.text,
  },
  sub: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.textSecondary,
  },
  facts: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  fact: {
    flex: 1,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: borderRadius.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    alignItems: "center",
  },
  factValue: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.sm,
    color: COLORS.text,
  },
  factLabel: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.xs,
    color: COLORS.textMuted,
  },
  lineHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  lineTitle: {
    fontFamily: fontFamily.medium,
    fontSize: fontSize.sm,
    color: COLORS.text,
  },
  lineQty: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.sm,
    color: COLORS.text,
  },
  bunches: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
  bunch: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  bunchText: {
    flex: 1,
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.text,
  },
});
