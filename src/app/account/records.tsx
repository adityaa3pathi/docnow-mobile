import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/consult/states';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Type, Fonts } from '@/constants/theme';
import { friendlyError, people, records } from '@/lib/consult/api';
import { RECORD_ACCESS_DAYS } from '@/lib/consult/consent';
import { sortPeople } from '@/lib/consult/people';
import { isInlineImage, MAX_RECORD_BYTES, pickedName, sizeLabel } from '@/lib/consult/records';
import { formatIstDay } from '@/lib/consult/time';
import type { PatientDocument } from '@/lib/consult/types';
import { isSelfPerson } from '@/lib/health';
import { gated } from '@/components/feature-gate';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

const PEOPLE_KEY = ['account', 'records-people'] as const;
const docsKey = (personId: string) => ['account', 'records', personId] as const;
type Docs = { documents: PatientDocument[]; max: number };
const PICK_OPTIONS = { mediaTypes: ['images'] as ImagePicker.MediaType[], quality: 0.8, exif: false };

/**
 * Old prescriptions, discharge summaries and outside lab reports, kept per person. A doctor sees
 * them only for a booking the patient chose to share their health record with.
 */
function MedicalRecordsScreen() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: PEOPLE_KEY,
    // A thin profile can not make a Self person, and that is fine to skip.
    queryFn: async () => sortPeople(await people.ensureSelf().catch(() => undefined).then(() => people.list())),
  });
  const [chosenId, setChosenId] = useState<string | null>(null);
  const person = list.data?.find((p) => p.id === chosenId) ?? list.data?.[0] ?? null;
  const docs = useQuery({
    queryKey: docsKey(person?.id ?? ''),
    queryFn: () => records.list(person!.id),
    enabled: !!person,
    // Links are signed for an hour: read them again well before, so thumbnails keep loading.
    staleTime: 20 * 60_000,
    refetchInterval: 30 * 60_000,
  });
  const [uploading, setUploading] = useState<{ done: number; of: number } | null>(null);
  const [notice, setNotice] = useState<{ text: string; settings?: boolean } | null>(null);

  const pull = usePullRefresh(() => docs.refetch());
  if (list.isLoading) return <LoadingBlock variant="screen" label="Loading medical records" />;
  if (!list.data) {
    return (
      <View style={styles.pad}>
        <ErrorState message={list.error ? friendlyError(list.error) : 'We could not load your medical records.'} onRetry={() => void list.refetch()} />
      </View>
    );
  }
  if (!person) {
    return (
      <View style={styles.pad}>
        <Notice tone="info">Complete your profile first, then add records here.</Notice>
      </View>
    );
  }

  const files = docs.data?.documents ?? null;
  const max = docs.data?.max ?? 50;
  const full = !!files && files.length >= max;
  const forName = isSelfPerson(person) ? 'you' : person.name;

  async function pick(source: 'camera' | 'library') {
    if (!person || !files || uploading) return;
    setNotice(null);
    const room = max - files.length;
    if (room <= 0) {
      setNotice({ text: `You can keep up to ${max} files for each person. Delete one to add another.` });
      return;
    }
    // Only the camera asks. The system photo picker needs no permission: the person chooses what the app gets.
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setNotice(perm.canAskAgain ? { text: 'Allow access to your camera to add records.' } : { text: 'DocNow cannot use your camera. Turn it on in Settings.', settings: true });
        return;
      }
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(PICK_OPTIONS)
        : await ImagePicker.launchImageLibraryAsync({ ...PICK_OPTIONS, allowsMultipleSelection: true, selectionLimit: Math.min(room, 10) });
    if (result.canceled) return;

    const assets = result.assets.slice(0, room);
    const tooBig = assets.filter((a) => (a.fileSize ?? 0) > MAX_RECORD_BYTES).length;
    const toSend = assets.filter((a) => (a.fileSize ?? 0) <= MAX_RECORD_BYTES);
    // Uploads land in the list of the person they were for, even after a switch.
    const ownerId = person.id;
    const failed: string[] = [];
    setUploading({ done: 0, of: toSend.length });
    for (const [i, a] of toSend.entries()) {
      const mimeType = a.mimeType || 'image/jpeg';
      try {
        const doc = await records.upload(ownerId, { uri: a.uri, name: pickedName(a.fileName, mimeType, files.length + i + 1), mimeType });
        queryClient.setQueryData<Docs>(docsKey(doc.patientId), (cur) => (cur ? { ...cur, documents: [doc, ...cur.documents] } : cur));
      } catch (e) {
        failed.push(friendlyError(e, 'The file could not be uploaded. Please try again.'));
      }
      setUploading({ done: i + 1, of: toSend.length });
    }
    setUploading(null);
    const problems = [
      ...(tooBig ? [`${tooBig === 1 ? 'One photo is' : `${tooBig} photos are`} over 10 MB and ${tooBig === 1 ? 'was' : 'were'} not added.`] : []),
      ...(failed.length ? [failed.length === 1 ? failed[0] : `${failed.length} photos could not be uploaded. Please try again.`] : []),
    ];
    if (problems.length) setNotice({ text: problems.join(' ') });
  }

  /** Opens a fresh signed link: the one on screen may be close to its hour. */
  async function view(d: PatientDocument) {
    setNotice(null);
    try {
      const fresh = await records.list(d.patientId);
      queryClient.setQueryData<Docs>(docsKey(d.patientId), fresh);
      const now = fresh.documents.find((x) => x.id === d.id);
      if (!now) {
        setNotice({ text: 'This file was deleted.' });
        return;
      }
      await WebBrowser.openBrowserAsync(now.url);
    } catch (e) {
      setNotice({ text: friendlyError(e, 'The file could not be opened. Please try again.') });
    }
  }

  function confirmRemove(d: PatientDocument) {
    Alert.alert('Delete this file?', `“${d.name}” is deleted for good. Doctors you shared your record with can no longer open it.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          records
            .remove(d.id)
            .then(() => queryClient.setQueryData<Docs>(docsKey(d.patientId), (cur) => (cur ? { ...cur, documents: cur.documents.filter((x) => x.id !== d.id) } : cur)))
            .catch((e) => setNotice({ text: friendlyError(e, 'The file could not be deleted. Please try again.') }));
        },
      },
    ]);
  }

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl {...pull} tintColor={Colors.primary} />}>
      <Text style={styles.intro}>
        Keep old prescriptions, discharge summaries and outside lab reports here. A doctor sees them only when you tick “Share health record” for a
        consultation, and only until {RECORD_ACCESS_DAYS} days after it.
      </Text>

      {list.data.length > 1 ? (
        <View style={styles.people} accessibilityRole="radiogroup" accessibilityLabel="Whose records">
          {list.data.map((p) => {
            const on = p.id === person.id;
            return (
              <Pressable
                key={p.id}
                onPress={() => { setChosenId(p.id); setNotice(null); }}
                style={[styles.person, on && styles.personOn]}
                accessibilityRole="radio"
                accessibilityLabel={isSelfPerson(p) ? `${p.name} (you)` : `${p.name}, ${p.relation}`}
                accessibilityState={{ checked: on }}
                aria-checked={on}>
                <Text style={[styles.personText, on && styles.personTextOn]} numberOfLines={1}>{isSelfPerson(p) ? 'You' : p.name}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.actions}>
        <View style={styles.flexItem}>
          <ActionButton label="Take photo" variant="soft" disabled={!files || full || !!uploading} onPress={() => void pick('camera')} />
        </View>
        <View style={styles.flexItem}>
          <ActionButton
            label="Add from gallery"
            busyLabel={uploading ? `Uploading ${Math.min(uploading.done + 1, uploading.of)} of ${uploading.of}` : undefined}
            busy={!!uploading}
            disabled={!files || full}
            onPress={() => void pick('library')}
          />
        </View>
      </View>
      <Text style={styles.small}>
        {files ? `${files.length} of ${max} files. ` : ''}Photos up to 10 MB each. PDFs added on the website show here too.
      </Text>

      {notice ? (
        <View style={styles.notice} accessibilityRole="alert">
          <Text style={styles.noticeText}>{notice.text}</Text>
          {notice.settings ? (
            <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button">
              <Text style={styles.link}>Open Settings</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {docs.isLoading ? (
        <LoadingBlock label="Loading files" />
      ) : !files ? (
        <ErrorState message={docs.error ? friendlyError(docs.error) : 'We could not load these files.'} onRetry={() => void docs.refetch()} />
      ) : files.length === 0 ? (
        <EmptyState title={`No files yet for ${forName}`} body="Take a photo of an old prescription or report, or add one from your gallery." />
      ) : (
        <View style={styles.list}>
          {files.map((d) => (
            <View key={d.id} style={styles.row} testID={`record-${d.id}`}>
              <Pressable
                style={styles.open}
                onPress={() => void view(d)}
                accessibilityRole="button"
                accessibilityLabel={`View ${d.name}`}>
                {isInlineImage(d.mimeType) ? (
                  <Image source={{ uri: d.url }} style={styles.thumb} contentFit="cover" />
                ) : (
                  <View style={[styles.thumb, styles.fileIcon]}>
                    <Text style={styles.fileIconText}>📄</Text>
                  </View>
                )}
                <View style={styles.flexItem}>
                  <Text style={styles.name} numberOfLines={1}>{d.name}</Text>
                  <Text style={styles.small}>{formatIstDay(d.uploadedAt)} · {sizeLabel(d.sizeBytes)}</Text>
                </View>
              </Pressable>
              <Pressable onPress={() => confirmRemove(d)} hitSlop={8} style={styles.remove} accessibilityRole="button" accessibilityLabel={`Delete ${d.name}`}>
                <Text style={styles.removeText}>Delete</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  flexItem: { flex: 1, minWidth: 0 },
  pad: { flex: 1, padding: 16, backgroundColor: Colors.background },
  content: { padding: 16, gap: 12 },
  intro: { ...Type.small, color: Colors.inkMuted },
  small: { ...Type.caption, color: Colors.inkMuted },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  person: { maxWidth: '100%', paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  personOn: { borderColor: Colors.primary, backgroundColor: Colors.primary },
  personText: { ...Type.bodyStrong, color: Colors.ink },
  personTextOn: { color: Colors.onPrimary },
  actions: { flexDirection: 'row', gap: 10 },
  notice: { gap: 4, padding: 10, borderRadius: Radius.md, backgroundColor: Colors.warningSoft },
  noticeText: { ...Type.small, color: Colors.ink },
  link: { ...Type.bodyStrong, color: Colors.primary },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  thumb: { width: 48, height: 48, borderRadius: Radius.md, backgroundColor: Colors.cardMuted },
  fileIcon: { alignItems: 'center', justifyContent: 'center' },
  fileIconText: { fontFamily: Fonts.regular, fontSize: 22 },
  name: { ...Type.bodyStrong, color: Colors.ink },
  remove: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  removeText: { ...Type.bodyStrong, color: Colors.dangerInk },
});

// Dark launch: off for this person, the screen is not mounted and a link lands on Not available.
export default gated('consult', MedicalRecordsScreen);
