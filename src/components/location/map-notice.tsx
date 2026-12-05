import { LocateOff, MapPinOff, WifiOff } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Radius, Shadow, Space, Type } from '@/constants/theme';

export type MapProblem =
    | { kind: 'denied'; canAskAgain: boolean }
    | { kind: 'gps-off' }
    | { kind: 'unavailable' }
    | { kind: 'offline' };

interface Props {
    problem: MapProblem;
    /** Ask for location again (permission prompt or GPS dialog). */
    onAsk: () => void;
    onOpenSettings: () => void;
}

/** Why the map can't find the phone or name the spot, with the one thing that fixes it. The map still works by hand. */
export function MapNotice({ problem, onAsk, onOpenSettings }: Props) {
    const { title, text, action, onPress, Icon } = describe(problem, onAsk, onOpenSettings);
    return (
        <View style={styles.box} accessibilityRole="alert">
            <Icon size={20} color={Colors.warningInk} />
            <View style={styles.body}>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.text}>{text}</Text>
            </View>
            {action && onPress ? (
                <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={action} style={styles.action}>
                    <Text style={styles.actionText}>{action}</Text>
                </Pressable>
            ) : null}
        </View>
    );
}

function describe(problem: MapProblem, onAsk: () => void, onOpenSettings: () => void) {
    switch (problem.kind) {
        case 'denied':
            return {
                Icon: MapPinOff,
                title: 'Location access is off',
                text: 'Allow it to find you, or move the pin by hand.',
                action: problem.canAskAgain ? 'Allow' : 'Open settings',
                onPress: problem.canAskAgain ? onAsk : onOpenSettings,
            };
        case 'gps-off':
            return {
                Icon: LocateOff,
                title: "Your phone's location is off",
                text: 'Turn it on to find you, or move the pin by hand.',
                action: 'Turn on',
                onPress: onAsk,
            };
        case 'unavailable':
            return {
                Icon: LocateOff,
                title: 'We could not find you',
                text: 'Move the pin to your building.',
                action: 'Try again',
                onPress: onAsk,
            };
        case 'offline':
            return {
                Icon: WifiOff,
                title: 'You are offline',
                text: 'We will name this spot when you are back online.',
                action: null,
                onPress: null,
            };
    }
}

const styles = StyleSheet.create({
    box: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space[3],
        padding: Space[3],
        borderRadius: Radius.lg,
        backgroundColor: Colors.warningSoft,
        borderWidth: 1,
        borderColor: Colors.border,
        ...Shadow.card,
    },
    body: { flex: 1 },
    title: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.ink },
    text: { ...Type.caption, color: Colors.inkMuted },
    action: { minHeight: 36, justifyContent: 'center', paddingHorizontal: Space[2] },
    actionText: { ...Type.small, fontFamily: Fonts.semibold, color: Colors.primary },
});
