import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { Field } from '@/components/doctor/application-form';
import { ChangeNotice } from '@/components/doctor/change-notice';
import { DoctorPhotoUpload } from '@/components/doctor/photo-upload';
import { ActionButton, Card, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Type } from '@/constants/theme';
import { DOCTOR_ME_KEY, useDoctorMe } from '@/hooks/use-doctor-me';
import { useUnsavedWarning } from '@/hooks/use-unsaved-warning';
import { doctor as doctorApi, friendlyError } from '@/lib/consult/api';
import {
  editorKey, pendingChange, profileToEdit, sendOutcome, validateProfileForm, withChange,
  type ProfileForm, type SendNews, type SendOutcome,
} from '@/lib/consult/changes';
import { DOCTOR_GENDERS } from '@/lib/consult/doctorForm';
import type { DoctorGender, DoctorMe } from '@/lib/consult/types';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';

const SEND_TEXT = {
  sent: 'Sent for approval. Patients see the new details once a DocNow admin approves them.',
  withdrawn: 'These are your current details, so the change that was waiting for approval is cancelled.',
  unchanged: 'These are already your details, so there is nothing to approve.',
} as const;

export function ProfileDetails() {
  const { data: me } = useDoctorMe();
  const [news, setNews] = useState<SendNews>(null);
  if (!me) return null;
  // A new key (sent, taken back, approved or refused elsewhere) rebuilds the form from fresh data.
  const key = editorKey(me.changeRequests, 'PROFILE');
  return <ProfileEditor key={key} me={me} news={news?.key === key ? news.outcome : null} setNews={setNews} />;
}

function ProfileEditor({ me, news, setNews }: { me: DoctorMe; news: SendOutcome | null; setNews: (n: SendNews) => void }) {
  const queryClient = useQueryClient();
  const patchMe = (fn: (old: DoctorMe) => DoctorMe) =>
    queryClient.setQueryData<DoctorMe | null>(DOCTOR_ME_KEY, (old) => (old ? fn(old) : old));

  // A change waiting for approval is what the doctor last asked for, so the form starts from it.
  const [form, setForm] = useState<ProfileForm>(() => profileToEdit(me));
  const [saved, setSaved] = useState(() => JSON.stringify(profileToEdit(me)));
  const [errors, setErrors] = useState<Partial<Record<keyof ProfileForm, string>>>({});

  const dirty = useMemo(() => JSON.stringify(form) !== saved, [form, saved]);
  useUnsavedWarning(dirty);

  const set = (key: keyof ProfileForm) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setNews(null);
  };

  // Gender applies at once: patients filter by it, and it is not a claim an admin checks.
  const gender = useMutation({
    mutationFn: (g: DoctorGender) => doctorApi.updateMe({ gender: g }),
    // A read of /doctor/me still on its way would put the old version back over this answer.
    onMutate: () => queryClient.cancelQueries({ queryKey: DOCTOR_ME_KEY }),
    onSuccess: ({ doctor }) => patchMe((old) => ({ ...old, gender: doctor.gender })),
  });

  const send = useMutation({
    mutationFn: (body: { bio: string; languages: string[]; experienceYears: number }) => doctorApi.updateMe(body),
    // A read of /doctor/me still on its way would put the old version back over this answer.
    onMutate: () => queryClient.cancelQueries({ queryKey: DOCTOR_ME_KEY }),
    onSuccess: ({ doctor, request }, sent) => {
      const hadPending = !!pendingChange(me.changeRequests, 'PROFILE');
      setNews({ outcome: sendOutcome(hadPending, request), key: request?.id ?? 'live' });
      // Show what the server got (trimmed, languages without repeats), not the raw typing.
      const cleaned = profileToEdit({ ...sent, changeRequests: [] });
      setForm(cleaned);
      setSaved(JSON.stringify(cleaned));
      // A new request id remounts this form from it.
      patchMe((old) => ({ ...old, ...doctor, changeRequests: withChange(old.changeRequests, 'PROFILE', request) }));
    },
  });

  const submit = () => {
    setNews(null);
    send.reset();
    const checked = validateProfileForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    send.mutate(checked.value);
  };

  return (
    <KeyboardScreen style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" pointerEvents={send.isPending ? 'none' : 'auto'}>
        <Card>
          <Text style={styles.heading} accessibilityRole="header">Photo</Text>
          <DoctorPhotoUpload name={me.displayName} photoUrl={me.photoUrl} onUploaded={(photoUrl) => patchMe((old) => ({ ...old, photoUrl }))} />
        </Card>

        <Card>
          <Text style={styles.heading} accessibilityRole="header">Gender</Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Gender">
            {DOCTOR_GENDERS.map((g) => {
              const active = me.gender === g;
              return (
                <Pressable
                  key={g}
                  onPress={() => !active && !gender.isPending && gender.mutate(g)}
                  style={[styles.chip, active && styles.chipActive]}
                  accessibilityRole="radio"
                  accessibilityLabel={g}
                  accessibilityState={{ selected: active, checked: active, disabled: gender.isPending }}
                  aria-checked={active}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{g}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>
            {me.gender ? 'Saved at once. Patients can filter doctors by gender.' : 'Patients can filter doctors by gender. Please add yours.'}
          </Text>
          {gender.error ? <Notice tone="error">{friendlyError(gender.error)}</Notice> : null}
        </Card>

        <Card>
          <Text style={styles.heading} accessibilityRole="header">Details patients see</Text>
          <Text style={styles.hint}>A DocNow admin approves changes to these before patients see them.</Text>
          <ChangeNotice me={me} kind="PROFILE" />
          <Field
            label="About you"
            testID="profile-bio"
            hint="Your training, what you treat, how you like to work with patients. Up to 1000 characters."
            value={form.bio}
            onChangeText={set('bio')}
            error={errors.bio}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />
          <Field
            label="Languages you consult in"
            testID="profile-languages"
            hint="Separate them with commas, for example English, Hindi."
            value={form.languages}
            onChangeText={set('languages')}
            error={errors.languages}
          />
          <Field
            label="Years of experience"
            testID="profile-experience"
            value={form.experienceYears}
            onChangeText={set('experienceYears')}
            error={errors.experienceYears}
            keyboardType="number-pad"
            maxLength={2}
          />
          {send.error ? <Notice tone="error">{friendlyError(send.error)}</Notice> : null}
          {news ? <Notice tone={news === 'sent' ? 'success' : 'info'}>{SEND_TEXT[news]}</Notice> : null}
          <ActionButton label="Send for approval" busyLabel="Sending..." busy={send.isPending} disabled={!dirty} onPress={submit} />
        </Card>
      </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 16, gap: 12 },
  heading: { ...Type.titleSm, color: Colors.ink },
  hint: { ...Type.small, color: Colors.inkMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.borderStrong },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { ...Type.bodyStrong, color: Colors.ink },
  chipTextActive: { color: Colors.onPrimary },
});
