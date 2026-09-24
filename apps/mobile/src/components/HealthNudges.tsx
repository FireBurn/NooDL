import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { Button } from './Button';
import { ChipGroup } from './Choice';
import { Banner, Card, Section } from './Layout';
import { Text } from './Text';

/** Private health messages received. Shown only when there are some. */
export function ReceivedNudges() {
  const nudges = useQuery({ queryKey: ['nudges'], queryFn: () => api.healthNudges() });
  if (!nudges.data?.nudges.length) return null;
  return (
    <Section title="Private health messages">
      {nudges.data.nudges.map((n) => (
        <Card key={n.id}>
          <Text variant="caption" muted>
            {n.receivedOn}
          </Text>
          <Text>{n.text}</Text>
        </Card>
      ))}
    </Section>
  );
}

/** Suggest a check to people you have both confirmed meeting. Only rendered where the feature is enabled. */
export function SendNudges() {
  const convos = useQuery({ queryKey: ['conversations'], queryFn: () => api.conversations() });
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const send = async () => {
    try {
      await api.sendHealthNudges(chosen);
      setMessage({
        tone: 'success',
        text: 'Scheduled. They will receive it within three days, without your name.',
      });
      setChosen([]);
    } catch (e) {
      setMessage({ tone: 'danger', text: errorMessage(e) });
    }
  };
  return (
    <Section
      title="Suggest a check to people you met"
      description="They receive a message saying someone they connected with suggests a sexual health check. It never says who, never names an infection, and arrives after a random delay. Only people you have both confirmed meeting can receive it."
    >
      {message ? <Banner tone={message.tone} title={message.text} /> : null}
      <Card>
        <ChipGroup
          label="People"
          options={(convos.data?.conversations ?? []).map((c) => ({
            value: c.id,
            label: c.other.nickname,
          }))}
          selected={chosen}
          onChange={setChosen}
        />
        <Button label="Send privately" onPress={send} disabled={chosen.length === 0} />
      </Card>
    </Section>
  );
}
