import { Check, Search, SlidersHorizontal, X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Fonts, Radius, Shadow, Space, Type } from '@/constants/theme';
import {
  activeFilterCount, canAddLanguage, EXPERIENCE_STEPS, LANGUAGE_MAX, FEE_STEPS, isFiltered, NO_FILTERS, SEARCH_MAX, SORT_LABELS,
  type DoctorFilterState, type DoctorSort,
} from '@/lib/consult/doctorFilters';
import { formatRupees } from '@/lib/consult/format';

interface Option<T> { value: T; label: string }

export const SEARCH_DELAY_MS = 300;
const SORTS = (Object.keys(SORT_LABELS) as DoctorSort[]).map((s) => ({ value: s, label: SORT_LABELS[s] }));
const GENDERS: Option<'Female' | 'Male'>[] = [{ value: 'Female', label: 'Female doctor' }, { value: 'Male', label: 'Male doctor' }];
const EXPERIENCE = EXPERIENCE_STEPS.map((y) => ({ value: y, label: `${y}+ years` }));
const FEES = FEE_STEPS.map((f) => ({ value: f, label: `Up to ${formatRupees(f)}` }));
const toggle = <T,>(current: T | null, v: T) => (current === v ? null : v);
const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Name search; typing waits a moment before the list reloads. */
function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [sent, setSent] = useState(value);
  // Changed from outside (Clear all, going back): show it. Our own search coming back through the
  // params is skipped, so letters typed while it was on its way are kept.
  if (value !== seen) {
    setSeen(value);
    if (value !== sent.trim()) {
      setText(value);
      setSent(value);
    }
  }
  const latest = useRef(onSearch);
  useEffect(() => { latest.current = onSearch; });
  useEffect(() => {
    if (text.trim() === value.trim()) return;
    const t = setTimeout(() => {
      setSent(text);
      latest.current(text);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [text, value]);
  return (
    <View style={styles.searchRow}>
      <Search size={18} color={Colors.inkMuted} />
      <TextInput
        style={styles.search}
        value={text}
        onChangeText={setText}
        placeholder="Search doctors by name"
        placeholderTextColor={Colors.inkMuted}
        maxLength={SEARCH_MAX}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="words"
        accessibilityLabel="Search doctors by name"
        testID="doctor-search"
      />
      {text ? (
        <Pressable onPress={() => setText('')} style={styles.searchClear} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8}>
          <X size={18} color={Colors.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function Chip({ label, on, onPress, icon, hint, testID }: { label: string; on: boolean; onPress: () => void; icon?: ReactNode; hint?: string; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected: on }}
      aria-pressed={on}
      testID={testID}>
      {icon}
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function SheetGroup<T>({ title, options, selected, onPick, multi = false, disabled, note }: {
  title: string; options: Option<T>[]; selected: (v: T) => boolean; onPick: (v: T) => void; multi?: boolean;
  /** Choices that can't be picked right now (still shown). */
  disabled?: (v: T) => boolean;
  note?: string | null;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle} accessibilityRole="header">{title}</Text>
      <View style={styles.groupRow} accessibilityRole={multi ? undefined : 'radiogroup'} accessibilityLabel={title}>
        {options.map((o) => {
          const on = selected(o.value);
          const off = !on && !!disabled?.(o.value);
          return (
            <Pressable
              key={String(o.value)}
              onPress={() => onPick(o.value)}
              disabled={off}
              style={[styles.chip, on && styles.chipOn, off && styles.chipOff]}
              accessibilityRole={multi ? 'checkbox' : 'radio'}
              accessibilityLabel={o.label}
              accessibilityState={{ checked: on, disabled: off }}
              aria-checked={on}>
              {on ? <Check size={16} color={Colors.onPrimary} /> : null}
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

/** Every filter but Online now, and the sort, in one bottom sheet; nothing changes until "Show doctors". */
function FilterSheet({ value, onChange, languages }: { value: DoctorFilterState; onChange: (next: DoctorFilterState) => void; languages: string[] }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const set = (patch: Partial<DoctorFilterState>) => setDraft((d) => ({ ...d, ...patch }));
  const count = activeFilterCount(value) - (value.now ? 1 : 0) + (value.sort !== 'recommended' ? 1 : 0);
  // A chosen language this specialty no longer offers stays listed, so it can still be unticked.
  const langs = [...languages, ...draft.languages.filter((l) => !languages.includes(l))];
  const close = () => setOpen(false);
  return (
    <>
      <Chip
        label={count > 0 ? `Filters · ${count}` : 'Filters'}
        on={count > 0}
        onPress={() => { setDraft(value); setOpen(true); }}
        hint="Opens sort and filters"
        icon={<SlidersHorizontal size={16} color={count > 0 ? Colors.onPrimary : Colors.ink} />}
        testID="doctor-filters-open"
      />
      <Modal visible={open} animationType="slide" transparent onRequestClose={close}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Close" />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, Space[3]) }]} testID="doctor-filter-sheet">
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle} accessibilityRole="header">Filter and sort</Text>
              <Pressable onPress={close} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel="Close filters">
                <X size={20} color={Colors.inkMuted} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.sheetBody}>
              <SheetGroup<DoctorSort> title="Sort by" options={SORTS} selected={(s) => draft.sort === s} onPick={(s) => set({ sort: s })} />
              {langs.length > 0 ? (
                <SheetGroup<string> multi title="Language" options={langs.map((l) => ({ value: l, label: l }))}
                  selected={(l) => draft.languages.includes(l)} onPick={(l) => set({ languages: toggleIn(draft.languages, l) })}
                  disabled={(l) => !canAddLanguage(draft.languages, l)}
                  note={langs.some((l) => !draft.languages.includes(l) && !canAddLanguage(draft.languages, l)) ? `Pick up to ${LANGUAGE_MAX} languages.` : null} />
              ) : null}
              <SheetGroup title="Gender" options={GENDERS} selected={(g) => draft.gender === g} onPick={(g) => set({ gender: toggle(draft.gender, g) })} />
              <SheetGroup title="Experience" options={EXPERIENCE} selected={(y) => draft.minExperience === y} onPick={(y) => set({ minExperience: toggle(draft.minExperience, y) })} />
              <SheetGroup title="Fee" options={FEES} selected={(f) => draft.maxFee === f} onPick={(f) => set({ maxFee: toggle(draft.maxFee, f) })} />
            </ScrollView>
            <View style={styles.sheetFoot}>
              <Pressable
                style={[styles.footBtn, styles.footClear]}
                onPress={() => setDraft({ ...NO_FILTERS, q: draft.q, now: draft.now })}
                accessibilityRole="button"
                accessibilityLabel="Clear sort and filters">
                <Text style={styles.footClearText}>Clear</Text>
              </Pressable>
              <Pressable
                style={[styles.footBtn, styles.footApply]}
                onPress={() => {
                  // Only what the sheet owns: a search or Online now changed while it was open stays.
                  const { sort, languages: picked, gender, minExperience, maxFee } = draft;
                  onChange({ ...value, sort, languages: picked, gender, minExperience, maxFee });
                  close();
                }}
                accessibilityRole="button"
                accessibilityLabel="Show doctors"
                testID="doctor-filters-apply">
                <Text style={styles.footApplyText}>Show doctors</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

/** Search, Online now, the filter sheet and the count line above the Consult tab's doctor list. */
export function DoctorFilters({ value, onChange, languages, total, loading }: {
  value: DoctorFilterState;
  onChange: (next: DoctorFilterState) => void;
  languages: string[];
  /** Doctors matching, across every page; null while unknown. */
  total: number | null;
  loading: boolean;
}) {
  const matching = activeFilterCount(value) > 0 || value.q.trim() !== '';
  return (
    <View style={styles.wrap}>
      <SearchBox value={value.q} onSearch={(q) => onChange({ ...value, q })} />
      <View style={styles.row} accessibilityLabel="Filter and sort doctors">
        <Chip
          label="Online now"
          on={value.now}
          onPress={() => onChange({ ...value, now: !value.now })}
          hint="Shows only doctors who are online and free right now"
          icon={<View style={[styles.dot, { backgroundColor: value.now ? Colors.onPrimary : Colors.success }]} />}
          testID="doctor-online-now"
        />
        <FilterSheet value={value} onChange={onChange} languages={languages} />
      </View>
      <View style={styles.countRow}>
        <Text style={styles.count} accessibilityLiveRegion="polite" testID="doctor-count">
          {total === null ? (loading ? 'Loading doctors...' : '') : `${total} ${total === 1 ? 'doctor' : 'doctors'}${matching ? ' match' : ''}`}
        </Text>
        {isFiltered(value) ? (
          <Pressable onPress={() => onChange({ ...NO_FILTERS })} style={styles.clearAll} accessibilityRole="button" accessibilityLabel="Clear all filters">
            <Text style={styles.clearAllText}>Clear all</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

// Chips are 44 high pills; the chosen one takes the purple fill, like the website's filter row.
const styles = StyleSheet.create({
  wrap: { gap: Space[3], paddingHorizontal: Space[4] },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: Space[2], minHeight: 44, paddingLeft: Space[3], borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.borderStrong, backgroundColor: Colors.surface },
  search: { flex: 1, minHeight: 44, ...Type.body, color: Colors.ink },
  searchClear: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Space[2] },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: Space[4], borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.borderStrong, backgroundColor: Colors.surface },
  chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { ...Type.bodyStrong, color: Colors.ink },
  chipTextOn: { color: Colors.onPrimary },
  chipOff: { opacity: 0.4 },
  note: { ...Type.small, color: Colors.inkMuted },
  dot: { width: 8, height: 8, borderRadius: 4 },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space[3], minHeight: 24 },
  count: { ...Type.small, color: Colors.inkMuted, flexShrink: 1 },
  clearAll: { justifyContent: 'center', minHeight: 44, paddingLeft: Space[3] },
  clearAllText: { ...Type.bodyStrong, color: Colors.primary },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(31,26,43,0.4)' },
  sheet: { maxHeight: '85%', borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl, backgroundColor: Colors.surface, ...Shadow.raised },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: Space[4], paddingRight: Space[2], paddingVertical: Space[2], borderBottomWidth: 1, borderBottomColor: Colors.border },
  sheetTitle: { ...Type.titleSm, color: Colors.ink },
  iconBtn: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44 },
  sheetBody: { gap: Space[6], padding: Space[4] },
  group: { gap: Space[2] },
  groupTitle: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.ink },
  groupRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space[2] },
  sheetFoot: { flexDirection: 'row', gap: Space[3], paddingHorizontal: Space[4], paddingTop: Space[3], borderTopWidth: 1, borderTopColor: Colors.border },
  footBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: Radius.md },
  footClear: { flex: 1, borderWidth: 1, borderColor: Colors.borderStrong },
  footClearText: { ...Type.bodyStrong, color: Colors.ink },
  footApply: { flex: 2, backgroundColor: Colors.primary },
  footApplyText: { ...Type.bodyStrong, color: Colors.onPrimary },
});
