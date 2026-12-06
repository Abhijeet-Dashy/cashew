import { formatINR } from '@/lib/money';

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
};

/** Every rupee amount in the app goes through here: Indian grouping + tabular digits. */
export function Amount({ paise, tone = 'neutral', signed, className = '', style, ...rest }: AmountProps) {
  return (
    <AppText
      className={`${toneClass[tone]} ${className}`}
      style={[{ fontVariant: ['tabular-nums'] }, style]}
      {...rest}>
      {formatINR(paise, { sign: signed })}
    </AppText>
  );
}
