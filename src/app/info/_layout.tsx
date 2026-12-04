import { Stack } from 'expo-router';

import { StackHeader } from '@/constants/stack-header';

export default function InfoLayout() {
  return (
    <Stack
      screenOptions={StackHeader}>
      <Stack.Screen name="help" options={{ title: 'Help' }} />
      <Stack.Screen name="about" options={{ title: 'About DocNow' }} />
      <Stack.Screen name="contact" options={{ title: 'Contact' }} />
      <Stack.Screen name="corporate" options={{ title: 'Corporate enquiry' }} />
      <Stack.Screen name="terms" options={{ title: 'Terms' }} />
      <Stack.Screen name="privacy" options={{ title: 'Privacy' }} />
    </Stack>
  );
}
