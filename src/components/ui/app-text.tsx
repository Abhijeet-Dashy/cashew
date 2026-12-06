import { Text, type TextProps } from 'react-native';

type Variant = 'hero' | 'title' | 'body' | 'caption' | 'label';

const variantClass: Record<Variant, string> = {
  // Oversized, bold hero numbers / headings
  hero: 'font-bold text-5xl text-ink',
  title: 'font-semibold text-xl text-ink',
  body: 'font-medium text-base text-ink',
  caption: 'font-regular text-caption text-muted',
  // Small, uppercase-tracked, understated
  label: 'font-semibold text-label uppercase text-muted',
};

export type AppTextProps = TextProps & { variant?: Variant; className?: string };

export function AppText({ variant = 'body', className = '', ...rest }: AppTextProps) {
  return <Text className={`${variantClass[variant]} ${className}`} {...rest} />;
}
