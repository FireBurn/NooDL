import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

/**
 * Asks for notification permission and registers this device. Called only
 * when the person turns notifications on; never at start-up. Returns a
 * message to show if it could not be done.
 */
export async function enablePushOnThisDevice(): Promise<string | null> {
  if (Platform.OS === 'web') return 'Notifications are available in the Android and iOS apps.';
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return 'Notifications are turned off for NooDL in your phone settings.';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'NooDL',
      importance: Notifications.AndroidImportance.DEFAULT,
      // Lock screens show only the generic text the server sends.
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return 'Notifications are not set up in this build yet.';
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.registerPushToken(token.data);
  return null;
}

export async function disablePushOnThisDevice(): Promise<void> {
  await api.removePushToken();
}
