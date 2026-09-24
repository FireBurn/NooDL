import { Alert, Platform } from 'react-native';

/** A destructive-action confirmation that works on native and web. */
export function confirmAction(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: title, style: 'destructive', onPress: onConfirm },
  ]);
}
