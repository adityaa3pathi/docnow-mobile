import { Stack } from 'expo-router';

import { StackHeader } from '@/constants/stack-header';

export default function LocationLayout() {
  return (
    <Stack
      screenOptions={StackHeader}>
      <Stack.Screen name="city" options={{ title: 'Select your location' }} />
    </Stack>
  );
}
