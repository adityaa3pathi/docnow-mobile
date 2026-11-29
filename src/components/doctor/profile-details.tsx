import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Field } from '@/components/doctor/application-form';
import { ChangeNotice } from '@/components/doctor/change-notice';
import { DoctorPhotoUpload } from '@/components/doctor/photo-upload';
import { ActionButton, Card, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Type } from '@/constants/theme';
import { DOCTOR_ME_KEY, useDoctorMe } from '@/hooks/use-doctor-me';
import { useUnsavedWarning } from '@/hooks/use-unsaved-warning';
import { doctor as doctorApi, friendlyError } from '@/lib/consult/api';
import { profileToEdit, validateProfileForm, withChange, type ProfileForm } from '@/lib/consult/changes';
import { DOCTOR_GENDERS } from '@/lib/consult/doctorForm';
import type { DoctorGender, DoctorMe } from '@/lib/consult/types';

export function ProfileDetails() {
  const { data: me } = useDoctorMe();
  if (!me) return null;
  return <ProfileEditor me={me} />;
}

function ProfileEditor({ me }: { me: DoctorMe }) {
  const queryClient = useQueryClient();
  const patchMe = (fn: (old: DoctorMe) => DoctorMe) =>
    queryClient.setQueryData<DoctorMe | null>(DOCTOR_ME_KEY, (old) => (old ? fn(old) : old));

  // A change waiting for approval is what the doctor last asked for, so the form starts from it.
  const [form, setForm] = useState<ProfileForm>(() => profileToEdit(me));
  const [saved, setSaved] = useState(() => JSON.stringify(profileToEdit(me)));
  const [errors, setErrors] = useState<Partial<Record<keyof ProfileForm, string>>>({});
  const [done, setDone] = useState<null | 'sent' | 'unchanged'>(null);

  const dirty = useMemo(() => JSON.stringify(form) !== saved, [form, saved]);
  useUnsavedWarning(dirty);

  const set = (key: keyof ProfileForm) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDone(null);
  };

  // Gender applies at once: patients filter by it, and it is not a claim an admin checks.
  const gender = useMutation({
    mutationFn: (g: DoctorGender) => doctorApi.updateMe({ gender: g }),
    onSuccess: ({ doctor }) => patchMe((old) => ({ ...old, gender: doctor.gender })),
  });

  const send = useMutation({
    mutationFn: (body: { bio: string; languages: string[]; experienceYears: number }) => doctorApi.updateMe(body),
    onSuccess: ({ doctor, request }) => {
      patchMe((old) => ({ ...old, ...doctor, changeRequests: withChange(old.changeRequests, 'PROFILE', request) }));
      setSaved(JSON.stringify(form));
      setDone(request ? 'sent' : 'unchanged');
    },
  });

  const submit = () => {
    setDone(null);
    send.reset();
    const checked = validateProfileForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    send.mutate(checked.value);
  };

  /** After a take-back the form goes back to what patients see now. */
  const resetToLive = () => {
    const live = profileToEdit({ ...me, changeRequests: [] });
    setForm(live);
    setSaved(JSON.stringify(live));
    setErrors({});
    setDone(null);
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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
          <ChangeNotice me={me} kind="PROFILE" onWithdrawn={resetToLive} />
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
          {done === 'sent' ? (
            <Notice tone="success">Sent for approval. Patients see the new details once a DocNow admin approves them.</Notice>
          ) : done === 'unchanged' ? (
            <Notice tone="info">These are already your details, so there is nothing to approve.</Notice>
          ) : null}
          <ActionButton label="Send for approval" busyLabel="Sending..." busy={send.isPending} disabled={!dirty} onPress={submit} />
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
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
