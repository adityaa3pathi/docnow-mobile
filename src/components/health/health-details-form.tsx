import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Check, TriangleAlert } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { ActionButton, Notice } from '@/components/doctor/ui';
import { Colors, Radius, Type } from '@/constants/theme';
import { friendlyError, people, type Person } from '@/lib/consult/api';
import {
  addTags,
  ALLERGY_SUGGESTIONS,
  BLOOD_GROUPS,
  CONDITION_SUGGESTIONS,
  formFromPerson,
  healthBody,
  isSelfPerson,
  type HealthForm,
} from '@/lib/health';
import { TagField } from './tag-field';

interface Props {
  person: Person;
  /** `allergies`: just the allergy question (sign-up and booking prompts). `full`: everything. */
  mode?: 'full' | 'allergies';
  onSaved: (person: Person) => void;
  /** Shown as a second button, e.g. "Skip for now". */
  onSkip?: () => void;
  skipLabel?: string;
  saveLabel?: string;
  /** Told whether anything was typed or picked but not saved yet. */
  onDirtyChange?: (dirty: boolean) => void;
}

const LABEL = { allergies: 'Allergies', chronicConditions: 'Conditions', currentMedications: 'Medicines' } as const;

/** Allergies (with "No known allergies"), and in full mode conditions, medicines and blood group. */
export function HealthDetailsForm({ person, mode = 'full', onSaved, onSkip, skipLabel = 'Skip for now', saveLabel = 'Save', onDirtyChange }: Props) {
  const [initial, setInitial] = useState<HealthForm>(() => formFromPerson(person));
  const [form, setForm] = useState<HealthForm>(initial);
  const [drafts, setDrafts] = useState({ allergies: '', chronicConditions: '', currentMedications: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = mode === 'full';
  const self = isSelfPerson(person);
  const set = (patch: Partial<HealthForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setError(null);
  };
  const setDraft = (key: keyof typeof drafts) => (v: string) => setDrafts((d) => ({ ...d, [key]: v }));

  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || Object.values(drafts).some((d) => d.trim());
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  // Leaving (another person picked, or saved) takes the unsaved state with it.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  async function save() {
    // Anything still typed in a box counts, so a person who never pressed Add loses nothing;
    // if it can't be added (too long, too many), say so instead of saving without it.
    const added = {
      allergies: addTags(form.allergies, drafts.allergies),
      chronicConditions: addTags(form.chronicConditions, drafts.chronicConditions),
      currentMedications: addTags(form.currentMedications, drafts.currentMedications),
    };
    const problem = (Object.keys(added) as (keyof typeof added)[]).find((k) => added[k].error);
    if (problem) {
      setError(`${LABEL[problem]}: ${added[problem].error} Nothing was saved.`);
      return;
    }
    const withDrafts: HealthForm = {
      ...form,
      allergies: added.allergies.list,
      chronicConditions: added.chronicConditions.list,
      currentMedications: added.currentMedications.list,
    };
    if (!full && !withDrafts.allergies.length && !withDrafts.noKnownAllergies) {
      setError('Add an allergy, or tick "No known allergies".');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await people.saveHealth(person.id, healthBody(withDrafts, !full));
      // Show what is stored now: typed entries become chips, so a later save can't drop them.
      const stored = formFromPerson({ ...person, ...saved });
      setInitial(stored);
      setForm(stored);
      setDrafts({ allergies: '', chronicConditions: '', currentMedications: '' });
      onSaved(saved);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const hasAllergies = form.allergies.length > 0 || !!drafts.allergies.trim();
  const tickDisabled = hasAllergies;
  return (
    <View style={styles.form}>
      <View style={styles.allergyBox}>
        <View style={styles.allergyHead}>
          <TriangleAlert size={16} color={Colors.dangerInk} />
          <Text style={styles.allergyTitle}>Allergies</Text>
        </View>
        <TagField
          label={self ? 'Medicines or foods you are allergic to' : `Medicines or foods ${person.name} is allergic to`}
          hint="Doctors see this before they prescribe."
          values={form.allergies}
          onChange={(allergies) => set({ allergies, ...(allergies.length ? { noKnownAllergies: false } : {}) })}
          draft={drafts.allergies}
          onDraftChange={setDraft('allergies')}
          placeholder="e.g. Penicillin"
          suggestions={ALLERGY_SUGGESTIONS}
          tone="warn"
          disabled={form.noKnownAllergies}
          testID="health-allergies"
        />
        <Pressable
          onPress={() => !tickDisabled && set({ noKnownAllergies: !form.noKnownAllergies })}
          disabled={tickDisabled}
          style={[styles.check, tickDisabled && styles.off]}
          accessibilityRole="checkbox"
          accessibilityLabel="No known allergies"
          accessibilityState={{ checked: form.noKnownAllergies, disabled: tickDisabled }}
          aria-checked={form.noKnownAllergies}>
          <View style={[styles.box, form.noKnownAllergies && styles.boxOn]}>
            {form.noKnownAllergies ? <Check size={16} color={Colors.onPrimary} strokeWidth={3} /> : null}
          </View>
          <View style={styles.flex}>
            <Text style={styles.checkLabel}>No known allergies</Text>
            {tickDisabled ? <Text style={styles.hint}>Remove the allergies above to tick this.</Text> : null}
          </View>
        </Pressable>
      </View>

      {full ? (
        <>
          <TagField
            label="Long-term conditions"
            values={form.chronicConditions}
            onChange={(chronicConditions) => set({ chronicConditions })}
            draft={drafts.chronicConditions}
            onDraftChange={setDraft('chronicConditions')}
            placeholder="e.g. Diabetes, BP"
            suggestions={CONDITION_SUGGESTIONS}
          />
          <TagField
            label="Medicines taken daily"
            values={form.currentMedications}
            onChange={(currentMedications) => set({ currentMedications })}
            draft={drafts.currentMedications}
            onDraftChange={setDraft('currentMedications')}
            placeholder="e.g. Metformin 500 mg"
          />
          <View style={styles.field}>
            <Text style={styles.label}>Blood group</Text>
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Blood group">
              {['', ...BLOOD_GROUPS].map((g) => {
                const on = form.bloodGroup === g;
                const text = g || "Don't know";
                return (
                  <Pressable
                    key={text}
                    onPress={() => set({ bloodGroup: g })}
                    style={[styles.bloodChip, on && styles.bloodChipOn]}
                    accessibilityRole="radio"
                    accessibilityLabel={`Blood group ${text}`}
                    accessibilityState={{ checked: on }}
                    aria-checked={on}>
                    <Text style={[styles.bloodText, on && styles.bloodTextOn]}>{text}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      ) : null}

      {error ? <Notice tone="error">{error}</Notice> : null}
      <ActionButton label={saveLabel} busyLabel="Saving..." busy={busy} onPress={() => void save()} />
      {onSkip ? <ActionButton label={skipLabel} variant="soft" disabled={busy} onPress={onSkip} /> : null}
      {!full ? (
        <Text style={[styles.hint, styles.center]}>
          Saved to {self ? 'your' : `${person.name}'s`} health details. You can change it any time in your profile.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  flex: { flex: 1 },
  off: { opacity: 0.5 },
  center: { textAlign: 'center' },
  allergyBox: { gap: 12, padding: 12, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.destructiveTint, backgroundColor: Colors.dangerSoft },
  allergyHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  allergyTitle: { ...Type.bodyStrong, color: Colors.dangerInk },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: Radius.sm, borderWidth: 2, borderColor: Colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface },
  boxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  checkLabel: { ...Type.bodyStrong, color: Colors.ink },
  field: { gap: 8 },
  label: { ...Type.bodyStrong, color: Colors.ink },
  hint: { ...Type.small, color: Colors.inkMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bloodChip: { minHeight: 44, minWidth: 52, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.borderStrong, backgroundColor: Colors.surface },
  bloodChipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  bloodText: { ...Type.bodyStrong, color: Colors.ink },
  bloodTextOn: { color: Colors.onPrimary },
});
