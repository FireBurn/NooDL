import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import type { UploadFile } from '@noodl/api-client';

/** Picks or takes a photo and returns something the API client can upload. EXIF is not requested; the server strips it anyway. */
export async function pickImage(source: 'camera' | 'library'): Promise<UploadFile | null> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 0.8,
    exif: false,
  };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  if (Platform.OS === 'web') return await (await fetch(asset.uri)).blob();
  return { uri: asset.uri, name: 'image.jpg', type: asset.mimeType ?? 'image/jpeg' };
}
