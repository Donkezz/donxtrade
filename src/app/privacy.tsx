import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';

/** Each section is a `privacy.<id>Title` / `privacy.<id>Text` pair in the locale files. */
const SECTIONS = ['stored', 'location', 'maps', 'media', 'none', 'delete', 'changes'] as const;

/**
 * What the app does with the user's data. Shown from the profile. Kept honest to the
 * current build: everything lives in AsyncStorage on the phone, nothing goes to a server.
 */
export default function PrivacyScreen() {
  const { t } = useTranslation();

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ title: t('privacy.title'), headerBackButtonDisplayMode: 'minimal' }} />
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText style={styles.intro}>{t('privacy.intro')}</ThemedText>
        {SECTIONS.map((id) => (
          <View key={id} style={styles.section}>
            <ThemedText type="smallBold" style={styles.sectionTitle}>
              {t(`privacy.${id}Title`)}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(`privacy.${id}Text`)}
            </ThemedText>
          </View>
        ))}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: Spacing.four,
    paddingBottom: Spacing.six,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  intro: {
    marginBottom: Spacing.four,
  },
  section: {
    marginBottom: Spacing.four,
  },
  sectionTitle: {
    marginBottom: Spacing.one,
  },
});
