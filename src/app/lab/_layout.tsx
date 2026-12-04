import { Stack } from 'expo-router';

import { StackHeader } from '@/constants/stack-header';

export default function LabLayout() {
    return (
        <Stack
            screenOptions={StackHeader}>
            <Stack.Screen name="bookings" options={{ title: 'Lab bookings' }} />
            <Stack.Screen name="booking/[id]" options={{ title: 'Booking' }} />
            <Stack.Screen name="reports" options={{ title: 'Lab reports' }} />
        </Stack>
    );
}
