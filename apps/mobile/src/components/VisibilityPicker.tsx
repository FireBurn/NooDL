import type { Visibility } from '@noodl/shared';
import { ChipGroup } from './Choice';

const OPTIONS = [
  { value: 'public', label: 'Everyone' },
  { value: 'matches', label: 'Matches' },
  { value: 'chosen', label: 'People I choose' },
  { value: 'private', label: 'Only me' },
] as const;

export function VisibilityPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Visibility;
  onChange: (v: Visibility) => void;
}) {
  return (
    <ChipGroup
      label={`Who can see ${label}`}
      multiple={false}
      options={OPTIONS}
      selected={[value]}
      onChange={(next) => {
        const v = next[0];
        if (v) onChange(v);
      }}
    />
  );
}
