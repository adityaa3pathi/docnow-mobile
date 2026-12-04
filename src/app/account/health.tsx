import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/ui/pressable';
import { ErrorState, LoadingBlock } from '@/components/consult/states';
import { Card, Notice } from '@/components/doctor/ui';
import { HealthDetailsForm } from '@/components/health/health-details-form';
import { Colors, Radius, Type } from '@/constants/theme';
import { friendlyError, people, type Person } from '@/lib/consult/api';
import { sortPeople } from '@/lib/consult/people';
import { allergyState, isSelfPerson } from '@/lib/health';
import { gated } from '@/components/feature-gate';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';

const PEOPLE_KEY = ['account', 'health-people'] as const;

/** Health details per person on the account: what doctors see before they prescribe. */
function HealthDetailsScreen() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: PEOPLE_KEY,
    // A thin profile can not make a Self person, and that is fine to skip.
    queryFn: async () => sortPeople(await people.ensureSelf().catch(() => undefined).then(() => people.list())),
  });
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [savedFor, setSavedFor] = useState<string | null>(null);

  if (list.isLoading) return <LoadingBlock variant="screen" label="Loading health details" />;
  if (!list.data) {
    return (
      <View style={styles.pad}>
        <ErrorState message={list.error ? friendlyError(list.error) : 'We could not load your health details.'} onRetry={() => void list.refetch()} />
      </View>
    );
  }
  if (!list.data.length) {
    return (
      <View style={styles.pad}>
        <Notice tone="info">Add yourself or a family member first, under Family Members.</Notice>
      </View>
    );
  }

  const person = list.data.find((p) => p.id === chosenId) ?? list.data[0];
  const saved = (p: Person) => {
    queryClient.setQueryData<Person[]>(PEOPLE_KEY, (cur) => cur?.map((x) => (x.id === p.id ? { ...x, ...p } : x)));
    setSavedFor(p.id);
  };

  return (
    <KeyboardScreen style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>Doctors see these before they prescribe. Keep them up to date for everyone you book for.</Text>
        {list.data.length > 1 ? (
          <View style={styles.people} accessibilityRole="radiogroup" accessibilityLabel="Whose health details">
            {list.data.map((p) => {
              const on = p.id === person.id;
              const unknown = allergyState(p) === 'unknown';
              return (
                <Pressable
                  key={p.id}
                  onPress={() => { setChosenId(p.id); setSavedFor(null); }}
                  style={[styles.person, on && styles.personOn]}
                  accessibilityRole="radio"
                  accessibilityLabel={`${isSelfPerson(p) ? 'You' : p.name}${unknown ? ', allergies not answered' : ''}`}
                  accessibilityState={{ checked: on }}
                  aria-checked={on}>
                  <Text style={[styles.personText, on && styles.personTextOn]}>{isSelfPerson(p) ? 'You' : p.name}</Text>
                  {unknown ? <View style={styles.dot} /> : null}
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <Card>
          <Text style={styles.heading} accessibilityRole="header">{isSelfPerson(person) ? 'Your health details' : `${person.name}'s health details`}</Text>
          <HealthDetailsForm key={person.id} person={person} onSaved={saved} />
          {savedFor === person.id ? <Notice tone="success">Saved. Doctors will see this at the next consultation.</Notice> : null}
        </Card>
      </ScrollView>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.surfaceSubtle },
  pad: { flex: 1, padding: 16, backgroundColor: Colors.surfaceSubtle },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  intro: { ...Type.small, color: Colors.inkMuted },
  heading: { ...Type.titleSm, color: Colors.ink },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.borderStrong, backgroundColor: Colors.surface },
  personOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  personText: { ...Type.bodyStrong, color: Colors.ink },
  personTextOn: { color: Colors.onPrimary },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.warning },
});

// Dark launch: off for this person, the screen is not mounted and a link lands on Not available.
export default gated('consult', HealthDetailsScreen);
