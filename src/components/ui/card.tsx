import { View, type ViewProps } from 'react-native';

type CardProps = ViewProps & { raised?: boolean; className?: string };

/** Charcoal surface, generous radius, whisper-thin border, no shadow. */
export function Card({ raised, className = '', ...rest }: CardProps) {
  return (
    <View
      className={`rounded-card border border-border p-5 ${raised ? 'bg-elevated' : 'bg-surface'} ${className}`}
      {...rest}
    />
  );
}
