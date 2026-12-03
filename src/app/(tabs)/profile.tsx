import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Trash } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius } from '@/constants/theme';
import { useDoctorMe } from '@/hooks/use-doctor-me';
import { useFeatures } from '@/lib/features';
import { api, errorMessage } from '@/lib/api';
import { DELETE_ACCOUNT_MESSAGE, DELETE_ACCOUNT_TITLE } from '@/lib/account';
import { account } from '@/lib/account/api';
import { walletBalanceText } from '@/lib/account/wallet';
import { useAuth } from '@/lib/auth';
import { hapticNotify, NotificationFeedbackType } from '@/lib/haptics';
import { clearPushRegistration } from '@/lib/push-registration';

function MenuRow({ icon, title, sub, value, onPress }: { icon: string; title: string; sub?: string; value?: string; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, value, sub].filter(Boolean).join('. ')}>
      <View style={styles.menuLeft}>
        <Text style={styles.menuIcon}>{icon}</Text>
        <View style={styles.flex}>
          <Text style={styles.menuTitle}>{title}</Text>
          {sub ? <Text style={styles.menuSub}>{sub}</Text> : null}
        </View>
      </View>
      {value ? <Text style={styles.menuValue}>{value}</Text> : null}
      <Text style={styles.menuChevron}>›</Text>
    </Pressable>
  );
}

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, signOut, signOutEverywhere } = useAuth();
  const doctor = useDoctorMe();
  // Dark launch: consult links (and the doctor area) show only to people consult is on for.
  const { consult, push_campaigns } = useFeatures();
  const notificationsSub = consult && push_campaigns ? 'Offers, updates and medicine reminders' : consult ? 'Medicine reminder times' : 'Offers and updates';
  const doctorLabel = doctor.isSuccess && doctor.data === null ? 'Join as a Doctor' : 'Doctor Practice Area';

  const profile = useQuery({ queryKey: ['account', 'profile'], queryFn: account.profile });
  const balance = profile.data?.wallet?.balance;
  const [leavingAll, setLeavingAll] = useState(false);

  const [deleting, setDeleting] = useState(false);

  async function deleteAccount() {
    setDeleting(true);
    try {
      await api.delete('/api/profile');
      hapticNotify(NotificationFeedbackType.Success);
      // The server already dropped this phone's push token; skip the call that would now be refused.
      await clearPushRegistration();
      // Signing out clears the saved tokens; the auth guard then shows the login screen.
      await signOut();
    } catch (e) {
      setDeleting(false);
      hapticNotify(NotificationFeedbackType.Error);
      Alert.alert('Account not deleted', errorMessage(e, 'We could not delete your account. Please try again.'));
    }
  }

  const handleDeleteAccount = () => {
    Alert.alert(DELETE_ACCOUNT_TITLE, DELETE_ACCOUNT_MESSAGE, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete My Account', style: 'destructive', onPress: () => void deleteAccount() },
    ]);
  };

  const handleSignOut = () => {
    Alert.alert('Log Out', 'Are you sure you want to log out of DocNow?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: signOut,
      },
    ]);
  };

  const handleSignOutEverywhere = () => {
    Alert.alert('Log out of all devices?', 'Every phone and browser signed in to this account will be logged out.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out everywhere',
        style: 'destructive',
        onPress: () => {
          setLeavingAll(true);
          signOutEverywhere()
            .catch((e) => Alert.alert('Could not log out', errorMessage(e, 'Please try again.')))
            .finally(() => setLeavingAll(false));
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Account & Settings</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* User Identity Card */}
        <View style={styles.userCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(user?.name || user?.mobile || 'D').charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.userName}>{user?.name || 'DocNow Patient'}</Text>
            <Text style={styles.userMobile}>+91 {user?.mobile}</Text>
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{user?.role || 'VERIFIED USER'}</Text>
            </View>
          </View>
        </View>

        {/* Section 1: Bookings & Activity */}
        <Text style={styles.sectionHeading}>YOUR HEALTH ACTIVITY</Text>
        <View style={styles.menuGroup}>
          {consult ? (
            <MenuRow icon="🩺" title="Doctor Consultations" sub="Upcoming appointments & video rooms" onPress={() => router.push('/consult/my')} />
          ) : null}
          <MenuRow icon="🧪" title="Diagnostic Test Bookings" sub="Phlebotomist tracking & lab reports" onPress={() => router.push('/tests/bookings')} />
          <MenuRow icon="📄" title="Lab Reports" sub="Every report, ready to open or share" onPress={() => router.push('/lab/reports')} />
        </View>

        {/* Section 2: Family, addresses and account */}
        <Text style={styles.sectionHeading}>FAMILY & PREFERENCES</Text>
        <View style={styles.menuGroup}>
          <MenuRow icon="👨‍👩‍👧‍👦" title="Family Members" sub="Add, edit, or remove patient profiles" onPress={() => router.push('/account/family')} />
          {consult ? (
            <>
              <MenuRow icon="❤️" title="Health Details" sub="Allergies, conditions, medicines, blood group" onPress={() => router.push('/account/health')} />
              <MenuRow icon="🗂️" title="Medical Records" sub="Old prescriptions and reports, shared only when you choose" onPress={() => router.push('/account/records')} />
              <MenuRow icon="📈" title="Vitals" sub="Blood pressure, sugar and periods" onPress={() => router.push('/account/vitals')} />
            </>
          ) : null}
          {consult || push_campaigns ? (
            <MenuRow icon="🔔" title="Notifications" sub={notificationsSub} onPress={() => router.push('/account/notifications')} />
          ) : null}
          <MenuRow icon="📍" title="Saved Addresses" sub="Where the sample collector comes" onPress={() => router.push('/account/addresses')} />
          <MenuRow icon="✏️" title="Edit Profile" sub="Name, email, age and gender" onPress={() => router.push('/account/edit')} />
          <MenuRow icon="🔑" title="Change Password" onPress={() => router.push('/account/password')} />
        </View>

        {/* Section 3: Money and rewards */}
        <Text style={styles.sectionHeading}>MONEY & REWARDS</Text>
        <View style={styles.menuGroup}>
          <MenuRow
            icon="👛"
            title="Wallet"
            sub="Balance and history"
            value={balance === undefined ? undefined : walletBalanceText(balance)}
            onPress={() => router.push('/account/wallet')}
          />
          <MenuRow icon="🎁" title="Refer and Earn" sub="Share your code with friends" onPress={() => router.push('/account/referrals')} />
        </View>

        {/* Section 3: For Practitioners. While consult is off a doctor gets a note, not a dead link. */}
        {consult ? (
          <>
            <Text style={styles.sectionHeading}>FOR PRACTITIONERS</Text>
            <View style={styles.menuGroup}>
              <MenuRow icon="👨‍⚕️" title={doctorLabel} sub="Manage practice hours, leaves & consultations" onPress={() => router.push('/doctor' as any)} />
            </View>
          </>
        ) : user?.role === 'DOCTOR' ? (
          <>
            <Text style={styles.sectionHeading}>FOR PRACTITIONERS</Text>
            <View style={[styles.menuGroup, styles.menuItem]} testID="doctor-area-soon">
              <Text style={styles.menuSub}>Your doctor practice area opens here when DocNow launches video consultations. You can use lab tests and reports in the meantime.</Text>
            </View>
          </>
        ) : null}

        <Text style={styles.sectionHeading}>HELP</Text>
        <View style={styles.menuGroup}>
          <MenuRow icon="💬" title="Help and Support" sub="Chat, call or write to us" onPress={() => router.push('/info/help')} />
          {consult ? <MenuRow icon="⭐" title="Rate DocNow" sub="Tell us how we are doing" onPress={() => router.push('/account/rate')} /> : null}
          <MenuRow icon="ℹ️" title="About DocNow" onPress={() => router.push('/info/about')} />
        </View>

        {/* Section 4: Trust & Compliance */}
        <Text style={styles.sectionHeading}>SECURITY & COMPLIANCE</Text>
        <View style={styles.menuGroup}>
          <View style={styles.menuItem}>
            <View style={styles.menuLeft}>
              <Text style={styles.menuIcon}>🔒</Text>
              <View>
                <Text style={styles.menuTitle}>DPDP Act Compliant</Text>
                <Text style={styles.menuSub}>256-bit encrypted health records & video consultations</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Logout Button */}
        <Pressable style={styles.logoutBtn} onPress={handleSignOut} accessibilityRole="button">
          <Text style={styles.logoutBtnText}>Log Out</Text>
        </Pressable>
        <Pressable
          style={[styles.logoutAllBtn, leavingAll && styles.busy]}
          onPress={handleSignOutEverywhere}
          disabled={leavingAll}
          accessibilityRole="button"
          accessibilityState={{ disabled: leavingAll, busy: leavingAll }}>
          <Text style={styles.logoutAllText}>{leavingAll ? 'Logging out everywhere...' : 'Log out of all devices'}</Text>
        </Pressable>

        {/* Danger zone: in-app account deletion (App Store 5.1.1(v)) */}
        <Text style={styles.sectionHeading}>DANGER ZONE</Text>
        <View style={[styles.menuGroup, styles.dangerGroup]}>
          <Pressable
            testID="delete-account"
            style={[styles.menuItem, styles.dangerItem]}
            onPress={handleDeleteAccount}
            disabled={deleting}
            accessibilityRole="button"
            accessibilityState={{ disabled: deleting, busy: deleting }}>
            <View style={styles.menuLeft}>
              <Trash size={20} color={Colors.destructive} />
              <View style={styles.flex}>
                <Text style={styles.dangerTitle}>Delete Account</Text>
                <Text style={styles.menuSub}>Permanently close your DocNow account</Text>
              </View>
            </View>
            {deleting ? <ActivityIndicator color={Colors.destructive} /> : null}
          </Pressable>
        </View>

        <Text style={styles.appVersion}>DocNow Mobile • Version {Constants.expoConfig?.version ?? '?'} (SDK 58)</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.foreground,
  },
  scroll: {
    padding: 16,
    paddingBottom: 40,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 20,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  avatarText: {
    fontSize: 24,
    fontWeight: '800',
    color: '#ffffff',
  },
  userName: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.foreground,
    marginBottom: 2,
  },
  userMobile: {
    fontSize: 14,
    color: Colors.mutedForeground,
    marginBottom: 6,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.primaryTint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.xs,
  },
  roleText: {
    fontSize: 10,
    fontWeight: '800',
    color: Colors.primary,
    letterSpacing: 0.5,
  },
  sectionHeading: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.mutedForeground,
    letterSpacing: 0.8,
    marginBottom: 8,
    marginLeft: 4,
  },
  menuGroup: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 20,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flex: 1,
  },
  menuIcon: {
    fontSize: 22,
  },
  menuTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.foreground,
    marginBottom: 2,
  },
  menuSub: {
    fontSize: 12,
    color: Colors.mutedForeground,
  },
  menuChevron: {
    fontSize: 20,
    color: Colors.mutedForeground,
    marginLeft: 8,
  },
  logoutBtn: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: Colors.destructive,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  logoutAllBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    marginBottom: 16,
  },
  logoutAllText: {
    color: Colors.destructive,
    fontSize: 14,
    fontWeight: '600',
  },
  busy: {
    opacity: 0.6,
  },
  pressed: {
    backgroundColor: Colors.surfaceMuted,
  },
  menuValue: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.foreground,
    marginLeft: 8,
  },
  logoutBtnText: {
    color: Colors.destructive,
    fontSize: 15,
    fontWeight: '700',
  },
  flex: {
    flex: 1,
  },
  dangerGroup: {
    borderColor: Colors.destructiveTint,
  },
  dangerItem: {
    borderBottomWidth: 0,
    minHeight: 56,
  },
  dangerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.destructive,
    marginBottom: 2,
  },
  appVersion: {
    textAlign: 'center',
    fontSize: 12,
    color: Colors.mutedForeground,
  },
});
