import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { Button } from './Button';
import { Banner, Card, Section } from './Layout';
import { Text } from './Text';
import { TextField } from './TextField';

/** The private encounter diary. Only rendered where the feature is enabled. */
export function Diary() {
  const queryClient = useQueryClient();
  const diary = useQuery({ queryKey: ['diary'], queryFn: () => api.diary() });
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    try {
      await api.addDiaryEntry(date, note);
      setNote('');
      await queryClient.invalidateQueries({ queryKey: ['diary'] });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Section
      title="Private diary"
      description="Your own notes, for you alone. They are encrypted, never shared, and not linked to anyone's account."
    >
      {error ? <Banner tone="danger" title={error} /> : null}
      <Card>
        <TextField
          label="Date"
          hint="Year, month and day"
          value={date}
          onChangeText={setDate}
          maxLength={10}
        />
        <TextField
          label="Note"
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={2000}
          style={{ minHeight: 80, textAlignVertical: 'top' }}
        />
        <Button label="Save note" onPress={add} disabled={!note.trim()} />
      </Card>
      {diary.data?.entries.map((e) => (
        <Card key={e.id}>
          <Text variant="bodyBold">{e.occurredOn}</Text>
          <Text>{e.note}</Text>
          <Button
            label="Delete"
            kind="danger"
            onPress={() =>
              api
                .deleteDiaryEntry(e.id)
                .then(() => queryClient.invalidateQueries({ queryKey: ['diary'] }))
            }
          />
        </Card>
      ))}
    </Section>
  );
}
