import { Text } from 'react-native';

import { Typography, amountColor, fadeHex, splitAmount } from '@/constants/typography';
import { formatINR } from '@/lib/money';
import { hasFontSize, hasTextColor } from '@/lib/text-color';

import { AppText, type AppTextProps } from './app-text';

type Tone = 'neutral' | 'inflow' | 'outflow' | 'alert';

const toneClass: Record<Tone, string> = {
  neutral: '',
  inflow: 'text-inflow',
  outflow: 'text-outflow',
  alert: 'text-alert',
};

type AmountProps = Omit<AppTextProps, 'children'> & {
  /** Integer paise. */
  paise: number;
  /** Semantic colour — reserved for real financial meaning. */
  tone?: Tone;
  /** Prefix positive values with "+". */
  signed?: boolean;
  /** Draws •••• instead of the figure, in the same type and line height so nothing shifts. */
  masked?: boolean;
};

/**
 * Every rupee amount in the app goes through here: Indian grouping, tabular Fraunces digits,
 * and the paise (".62") drawn lighter than the rupees.
 */
export function Amount({ paise, tone = 'neutral', signed, masked, variant = 'body', className = '', style, ...rest }: AmountProps) {
  const { whole, fraction } = splitAmount(formatINR(paise, { sign: signed }));
  // a colour passed in className wins over the tone's; never both
  const classes = hasTextColor(className) ? className : `${toneClass[tone]} ${className}`;
  const bold = variant === 'hero' || /(?:^|\s)font-bold(?=\s|$)/.test(className);
  // Fraunces sits taller than the UI font: give the oversized figures room for their commas
  const heroLine = variant === 'hero' && !hasFontSize(className) ? { lineHeight: 60 } : null;
  // and it is wide: a big balance shrinks to fit a narrow phone instead of breaking mid-number
  const heroFit = variant === 'hero' ? ({ numberOfLines: 1, adjustsFontSizeToFit: true } as const) : null;
  return (
    <AppText
      variant={variant}
      className={classes}
      style={[bold ? Typography.figureBold : Typography.figure, heroLine, style]}
      accessibilityLabel={masked ? 'Amount hidden' : undefined}
      {...heroFit}
      {...rest}>
      {masked ? '••••' : whole}
      {fraction && !masked ? <Text style={{ color: fadeHex(amountColor(classes, tone, variant)) }}>{fraction}</Text> : null}
    </AppText>
  );
}
