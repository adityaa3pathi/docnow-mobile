import { Stack } from 'expo-router';

import { StackHeader } from '@/constants/stack-header';

export default function RecordsLayout() {
  return (
    <Stack
      screenOptions={StackHeader}>
      <Stack.Screen name="report/[id]" options={{ title: 'Lab Report' }} />
    </Stack>
  );
}
