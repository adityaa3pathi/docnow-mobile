import { useQuery } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ActivityIndicator, Linking, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { BadgeCheck, ChevronRight, Download, FileText, FlaskConical, Share2, Stethoscope } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { errorStatus, friendlyError } from '@/lib/consult/api';
import { hapticImpact, hapticNotify, ImpactFeedbackStyle, NotificationFeedbackType } from '@/lib/haptics';
import { reportsApi } from '@/lib/tests/api';
import { formatFileSize, reportDateLabel, reportFileName, reportTitle } from '@/lib/tests/reports';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

type Busy = 'view' | 'download' | 'share' | null;

/** Target of `docnow://records/report/<reportId>`, e.g. from the "Your Lab Report is Ready" push. */
export default function ReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [busy, setBusy] = useState<Busy>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // The view token expires, so the details are re-read on every visit rather than cached long.
  const query = useQuery({
    queryKey: ['reports', 'detail', id],
    queryFn: () => reportsApi.detail(id),
    enabled: !!id,
    staleTime: 60_000,
    retry: (count, e) => errorStatus(e) !== 404 && count < 2,
  });
  const report = query.data;

  async function run(kind: Exclude<Busy, null>, action: () => Promise<void>, failure: string) {
    hapticImpact(ImpactFeedbackStyle.Light);
    setBusy(kind);
    setActionError(null);
    try {
      await action();
    } catch (e) {
      hapticNotify(NotificationFeedbackType.Error);
      setActionError(friendlyError(e, failure));
    } finally {
      setBusy(null);
    }
  }

  const pull = usePullRefresh(() => query.refetch());
  if (query.isLoading) return <LoadingBlock variant="screen" label="Loading your report" />;
  if (!report) {
    const missing = errorStatus(query.error) === 404;
    return (
      <View style={styles.pad}>
        <ErrorState
          message={missing ? 'This report is not available. It may belong to another account.' : friendlyError(query.error, 'We could not load your report.')}
          onRetry={missing ? undefined : () => void query.refetch()}
        />
      </View>
    );
  }

  const url = reportsApi.publicUrl(report.viewToken);
  const title = reportTitle(report.tests);
  const size = formatFileSize(report.fileSize);
  const preparing = report.fetchStatus !== 'STORED';

  const view = () =>
    run('view', async () => {
      await WebBrowser.openBrowserAsync(url, { toolbarColor: Colors.primary, controlsColor: Colors.primaryForeground });
    }, 'We could not open the report.');

  // The system browser saves the PDF to Downloads (Android) or Files (iOS) from its own menu.
  const download = () => run('download', () => Linking.openURL(url), 'We could not start the download.');

  // Shares the PDF itself, not the link, because the link stops working after a few days.
  const share = () =>
    run('share', async () => {
      if (!(await Sharing.isAvailableAsync())) {
        await Share.share({ message: `My DocNow lab report: ${url}` });
        return;
      }
      const file = await File.downloadFileAsync(url, new File(Paths.cache, reportFileName(report)), { idempotent: true });
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share lab report' });
    }, 'We could not prepare the report for sharing.');

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
      <Stack.Screen options={{ title: 'Lab Report' }} />

      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.heroIcon}>
            <FlaskConical size={22} color={Colors.primaryForeground} />
          </View>
          {report.verifiedAt ? (
            <View style={styles.verified} accessibilityLabel="Verified by the lab">
              <BadgeCheck size={14} color={Colors.success} />
              <Text style={styles.verifiedText}>Verified</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.heroTitle} accessibilityRole="header">{title}</Text>
        <Text style={styles.heroMeta}>
          {[report.patientName, reportDateLabel(report), report.isFullReport ? 'Full report' : 'Partial report'].filter(Boolean).join(' · ')}
        </Text>
      </View>

      {preparing ? (
        <View style={styles.note} accessibilityLiveRegion="polite">
          <Text style={styles.noteText}>We are fetching the PDF from the lab. Opening it may take a few seconds.</Text>
        </View>
      ) : null}

      {report.tests.length > 1 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Tests in this report</Text>
          <View style={styles.pills}>
            {report.tests.map((t) => (
              <View key={t} style={styles.pill}>
                <Text style={styles.pillText}>{t}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.card}>
        <Pressable
          style={[styles.primaryBtn, busy !== null && styles.dim]}
          onPress={view}
          disabled={busy !== null}
          accessibilityRole="button"
          accessibilityLabel="View report PDF">
          {busy === 'view' ? <ActivityIndicator color={Colors.primaryForeground} /> : (
            <View style={styles.btnRow}>
              <FileText size={18} color={Colors.primaryForeground} />
              <Text style={styles.primaryText}>View PDF</Text>
            </View>
          )}
        </Pressable>
        <View style={styles.row}>
          <Pressable
            style={[styles.outlineBtn, busy !== null && styles.dim]}
            onPress={download}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="Download report PDF">
            {busy === 'download' ? <ActivityIndicator color={Colors.primary} /> : (
              <View style={styles.btnRow}>
                <Download size={16} color={Colors.primary} />
                <Text style={styles.outlineText}>Download{size ? ` · ${size}` : ''}</Text>
              </View>
            )}
          </Pressable>
          <Pressable
            style={[styles.outlineBtn, busy !== null && styles.dim]}
            onPress={share}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="Share report">
            {busy === 'share' ? <ActivityIndicator color={Colors.primary} /> : (
              <View style={styles.btnRow}>
                <Share2 size={16} color={Colors.primary} />
                <Text style={styles.outlineText}>Share Report</Text>
              </View>
            )}
          </Pressable>
        </View>
        {actionError ? (
          <Text style={styles.errorText} accessibilityRole="alert">{actionError}</Text>
        ) : null}
      </View>

      <Pressable
        style={styles.consult}
        onPress={() => {
          hapticImpact(ImpactFeedbackStyle.Light);
          router.push('/(tabs)');
        }}
        accessibilityRole="button"
        accessibilityLabel="Consult a doctor about this report">
        <Stethoscope size={24} color={Colors.teal} />
        <View style={styles.flexText}>
          <Text style={styles.consultTitle}>Consult Doctor on this Report</Text>
          <Text style={styles.consultSub}>Pick a doctor and keep this report open during the video call.</Text>
        </View>
        <ChevronRight size={22} color={Colors.teal} />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  flexText: { flex: 1 },
  pad: { flex: 1, padding: 16, backgroundColor: Colors.background },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  hero: { gap: 6, padding: 18, borderRadius: Radius.xl, backgroundColor: Colors.primary },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  heroIcon: { width: 44, height: 44, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 255, 255, 0.16)' },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full, backgroundColor: Colors.successTint },
  verifiedText: { fontSize: 12, fontFamily: Fonts.bold, color: Colors.success },
  heroTitle: { fontSize: 20, fontFamily: Fonts.bold, color: Colors.primaryForeground },
  heroMeta: { fontFamily: Fonts.regular, fontSize: 13, color: 'rgba(255, 255, 255, 0.8)' },
  note: { padding: 12, borderRadius: Radius.md, backgroundColor: Colors.warningTint },
  noteText: { fontSize: 13, color: '#92400e', fontFamily: Fonts.semibold },
  card: { gap: 12, padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border },
  cardTitle: { fontSize: 14, fontFamily: Fonts.bold, color: Colors.foreground },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radius.full, backgroundColor: Colors.primaryTint },
  pillText: { fontSize: 12, fontFamily: Fonts.semibold, color: Colors.primary },
  row: { flexDirection: 'row', gap: 10 },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  primaryBtn: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.lg, backgroundColor: Colors.primary },
  primaryText: { color: Colors.primaryForeground, fontFamily: Fonts.bold, fontSize: 15 },
  outlineBtn: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.primary },
  outlineText: { color: Colors.primary, fontFamily: Fonts.bold, fontSize: 13 },
  dim: { opacity: 0.6 },
  errorText: { color: Colors.destructive, fontSize: 13, fontFamily: Fonts.semibold },
  consult: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: Radius.xl, backgroundColor: Colors.tealTint },
  consultTitle: { fontSize: 15, fontFamily: Fonts.bold, color: Colors.teal },
  consultSub: { fontFamily: Fonts.regular, fontSize: 12, color: Colors.foreground, marginTop: 2 },
});
