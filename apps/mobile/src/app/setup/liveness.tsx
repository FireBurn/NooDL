import type { LivenessChallenge } from '@noodl/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button } from '@/components/Button';
import { Banner, Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { api, errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

async function asUpload(uri: string) {
  if (Platform.OS === 'web') return await (await fetch(uri)).blob();
  return { uri, name: 'frame.jpg', type: 'image/jpeg' };
}

export default function Liveness() {
  const t = useTheme();
  const queryClient = useQueryClient();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [challenge, setChallenge] = useState<LivenessChallenge | null>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const start = async () => {
    setError(null);
    setBusy(true);
    try {
      setChallenge(await api.livenessChallenge());
      setIndex(0);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const capture = async () => {
    if (!challenge || !camera.current) return;
    setBusy(true);
    setError(null);
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.7, skipProcessing: false });
      if (!photo) throw new Error('No photo');
      const result = await api.livenessFrame(challenge.id, index, await asUpload(photo.uri));
      if (result.submitted) {
        setDone(true);
        await queryClient.invalidateQueries({ queryKey: ['verification'] });
      } else {
        setIndex(result.received);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Face check' }} />
        <Banner tone="success" title="Sent for review">
          A person at NooDL will look at your photos. They are kept only for the review and then
          deleted.
        </Banner>
        <Button label="Back to setup" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (!permission)
    return (
      <Screen>
        <Text>Checking camera access…</Text>
      </Screen>
    );
  if (!permission.granted) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Face check' }} />
        <Text variant="title">Camera access</Text>
        <Text muted>
          The face check needs your front camera. Photos are used only for this check.
        </Text>
        <Button label="Allow camera" onPress={requestPermission} />
        <Button
          label="Use the assisted check instead"
          kind="ghost"
          onPress={() => router.replace('/setup/assisted')}
        />
      </Screen>
    );
  }

  const prompt = challenge?.prompts[index];
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Face check' }} />
      {error ? <Banner tone="danger" title={error} /> : null}
      {!challenge ? (
        <>
          <Text variant="title">Live face check</Text>
          <Text muted>
            You will see three short instructions. Follow each one and take a photo. If you cannot
            do an instruction, the alternative underneath works just as well.
          </Text>
          <Button label="Start" onPress={start} loading={busy} />
        </>
      ) : (
        <>
          <Text variant="caption" muted accessibilityLiveRegion="polite">
            Step {index + 1} of {challenge.prompts.length}
          </Text>
          <Text variant="title" accessibilityLiveRegion="assertive">
            {prompt?.text}
          </Text>
          <Text muted>Or: {prompt?.alternative}</Text>
          <View
            style={{
              borderRadius: t.radius.lg,
              overflow: 'hidden',
              aspectRatio: 3 / 4,
              backgroundColor: t.colours.surfaceAlt,
            }}
          >
            <CameraView
              ref={camera}
              facing="front"
              style={{ flex: 1 }}
              accessibilityLabel="Camera preview"
            />
          </View>
          <Button label="Take photo" onPress={capture} loading={busy} />
        </>
      )}
      <Button
        label="I cannot do this check"
        kind="ghost"
        onPress={() => router.replace('/setup/assisted')}
      />
    </Screen>
  );
}
