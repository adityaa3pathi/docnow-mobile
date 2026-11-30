import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HealthDetailsForm } from '@/components/health/health-details-form';
import { Colors, Radius, Type } from '@/constants/theme';
import { allergyPromptDue, clearAllergyPrompt } from '@/lib/allergy-prompt';
import { useAuth } from '@/lib/auth';
import { people, type Person } from '@/lib/consult/api';

/**
 * Right after sign-up: "Any allergies?" for the new account's own person. Skippable; the consult
 * booking screen asks again if it was never answered.
 */
export function AllergyPrompt() {
  const { user } = useAuth();
  const [person, setPerson] = useState<Person | null>(null);
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();

  // Mounted once per signed-in user (keyed in the root layout), so it starts closed for each.
  useEffect(() => {
    let alive = true;
    void allergyPromptDue(user?.mobile).then((due) => {
      if (!alive || !due) return;
      setOpen(true);
      people.ensureSelf()
        .then((p) => alive && setPerson(p))
        // Nothing to ask about (the profile could not make a "Self" person): don't block the person.
        .catch(() => {
          if (!alive) return;
          setOpen(false);
          void clearAllergyPrompt();
        });
    });
    return () => {
      alive = false;
    };
  }, [user?.mobile]);

  const close = () => {
    setOpen(false);
    void clearAllergyPrompt();
  };

  if (!open) return null;
  return (
    <Modal visible animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} testID="allergy-prompt">
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.title} accessibilityRole="header">Any allergies?</Text>
            <Text style={styles.body}>Doctors check this before they prescribe. You can skip it now and add it later in your profile.</Text>
            {person ? (
              <HealthDetailsForm person={person} mode="allergies" onSaved={close} onSkip={close} />
            ) : (
              <ActivityIndicator color={Colors.primary} style={styles.spinner} accessibilityLabel="Loading" />
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20, 15, 31, 0.5)' },
  sheet: { maxHeight: '90%', backgroundColor: Colors.surface, borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl },
  content: { padding: 20, gap: 12 },
  title: { ...Type.title, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  spinner: { paddingVertical: 32 },
});
