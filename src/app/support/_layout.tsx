import { Stack } from 'expo-router';

import { StackHeader } from '@/constants/stack-header';

export default function SupportLayout() {
  return (
    <Stack
      screenOptions={StackHeader}>
      <Stack.Screen name="chat" options={{ title: 'DocNow support' }} />
    </Stack>
  );
}
