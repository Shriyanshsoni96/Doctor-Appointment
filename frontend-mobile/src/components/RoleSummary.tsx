import { StyleSheet, Text, View } from 'react-native';
import { ROLES, type Role } from '@medicare/shared';

/** Approved decision D3: Patient and Doctor use the mobile app; Admin is web-only. */
export const MOBILE_ROLES: readonly Role[] = ROLES.filter((role) => role !== 'ADMIN');

const LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  DOCTOR: 'Doctor — appointments and prescriptions',
  PATIENT: 'Patient — book, pay, upload reports',
};

export function RoleSummary() {
  return (
    <View accessibilityLabel="Mobile roles" style={styles.list}>
      {MOBILE_ROLES.map((role) => (
        <Text key={role} style={styles.item}>
          {LABELS[role]}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  item: { fontSize: 16, padding: 12, borderWidth: 1, borderColor: '#e4e4e7', borderRadius: 8 },
});
