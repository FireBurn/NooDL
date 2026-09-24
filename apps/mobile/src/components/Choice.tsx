import { Pressable, View } from 'react-native';
import { useTheme } from '@/theme';
import { Icon } from './Icon';
import { Text } from './Text';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

/** Selectable chips. Selection is shown with a tick and a heavier outline as well as colour. */
export function ChipGroup<T extends string>({
  label,
  options,
  selected,
  onChange,
  multiple = true,
}: {
  label: string;
  options: readonly ChoiceOption<T>[];
  selected: readonly T[];
  onChange: (next: T[]) => void;
  multiple?: boolean;
}) {
  const t = useTheme();
  const toggle = (value: T) => {
    if (!multiple) return onChange([value]);
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };
  return (
    <View
      accessibilityRole={multiple ? undefined : 'radiogroup'}
      accessibilityLabel={label}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs }}
    >
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <Pressable
            key={o.value}
            accessibilityRole={multiple ? 'checkbox' : 'radio'}
            // Radios and checkboxes both expose their state as checked (aria-checked).
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={o.label}
            onPress={() => toggle(o.value)}
            style={({ pressed }) => ({
              minHeight: t.minTouchTarget,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: t.space.md,
              borderRadius: t.radius.pill,
              borderWidth: on ? 2 : 1,
              borderColor: on ? t.colours.text : t.colours.border,
              backgroundColor: on ? t.colours.accent : t.colours.surface,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            {on ? <Icon name="check" size={18} colour={t.colours.onAccent} /> : null}
            <Text variant="bodyBold" colour={on ? t.colours.onAccent : t.colours.text}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A vertical list of radio options with descriptions, for settings with consequences. */
export function RadioList<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: t.space.xs }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={o.label}
            accessibilityHint={o.description}
            onPress={() => onChange(o.value)}
            style={{
              flexDirection: 'row',
              gap: t.space.sm,
              alignItems: 'flex-start',
              padding: t.space.sm,
              minHeight: t.minTouchTarget,
              borderRadius: t.radius.md,
              borderWidth: on ? 2 : 1,
              borderColor: on ? t.colours.text : t.colours.border,
              backgroundColor: t.colours.surface,
            }}
          >
            <View
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                borderWidth: 2,
                borderColor: t.colours.text,
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 2,
              }}
            >
              {on ? (
                <View
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 6,
                    backgroundColor: t.colours.text,
                  }}
                />
              ) : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="bodyBold">{o.label}</Text>
              {o.description ? (
                <Text variant="small" muted>
                  {o.description}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
