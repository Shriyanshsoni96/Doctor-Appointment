import { StyleSheet, Text, View } from 'react-native';
import { RoleSummary } from '@/components/RoleSummary';

/** Phase 0 placeholder. Sign-in, offline cache and sync arrive in Phase 9. */
export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        MEDICARE
      </Text>
      <Text style={styles.subtitle}>Doctor appointments and medical reports</Text>
      <RoleSummary />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 16, backgroundColor: '#fff' },
  title: { fontSize: 32, fontWeight: '700' },
  subtitle: { fontSize: 16, color: '#52525b' },
});
