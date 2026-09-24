import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { Pebble } from '@/components/Brand';
import { useTheme } from '@/theme';
import { api } from './api';

/** Signed URLs last five minutes; refetch a little before they expire. */
export function useMediaUrl(id: string | undefined) {
  return useQuery({
    queryKey: ['media', id],
    queryFn: () => api.mediaUrl(id as string),
    enabled: Boolean(id),
    staleTime: 4 * 60_000,
    gcTime: 4 * 60_000,
  });
}

export function RemoteImage({
  id,
  width,
  height,
  radius = 16,
  label,
  fallbackSeed,
}: {
  id: string | undefined;
  width: number;
  height: number;
  radius?: number;
  label: string;
  fallbackSeed: string;
}) {
  const url = useMediaUrl(id);
  const { reduceMotion } = useTheme();
  if (!id || url.isError || !url.data) {
    return (
      <View
        accessibilityLabel={label}
        style={{
          width,
          height,
          borderRadius: radius,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#FFF6EA',
        }}
      >
        <Pebble seed={fallbackSeed} size={Math.min(width, height)} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri: url.data.url }}
      accessibilityLabel={label}
      style={{ width, height, borderRadius: radius }}
      contentFit="cover"
      // Private media must not persist on disk after the session.
      cachePolicy="memory"
      transition={reduceMotion ? 0 : 150}
    />
  );
}
