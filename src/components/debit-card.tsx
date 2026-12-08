/**
 * The building blocks of a debit-style card. Everything drawn on a card takes its colour from the
 * face's contrast tokens (`getCardContrastTokens`) — never from the theme's text classes.
 */
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type TextProps } from 'react-native';

import { FontFamily, Typography, splitAmount } from '@/constants/typography';
import type { CardContrastTokens, CardFace } from '@/lib/card-style';
import { formatINR } from '@/lib/money';

export const CARD_RADIUS = 24;

/** Gradient body, diagonal sheen, hairline rim and a specular top edge. */
export function DebitCard({ face, height, children }: { face: CardFace; height: number; children: ReactNode }) {
  return (
    <View
      style={{
        height,
        borderRadius: CARD_RADIUS,
        borderWidth: 1,
        borderColor: face.border,
        borderTopColor: face.topEdge,
        overflow: 'hidden',
        backgroundColor: face.stops[1],
      }}>
      <LinearGradient colors={face.stops} locations={face.locations} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <LinearGradient
        colors={['rgba(255, 255, 255, 0)', face.sheen, 'rgba(255, 255, 255, 0)']}
        locations={[0.28, 0.46, 0.68]}
        start={{ x: 0, y: 0.1 }}
        end={{ x: 1, y: 0.9 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={{ flex: 1, padding: 14 }}>{children}</View>
    </View>
  );
}

/** The header mark: a minimal chip, like the contact plate on a bank card. */
export function CardEmblem({ tokens }: { tokens: CardContrastTokens }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 28, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: tokens.inkMuted, backgroundColor: tokens.pillSoft, justifyContent: 'center', gap: 4 }}>
      <View style={{ height: 1.5, backgroundColor: tokens.inkMuted }} />
      <View style={{ height: 1.5, backgroundColor: tokens.inkMuted }} />
    </View>
  );
}

type CardFont = 'regular' | 'medium' | 'semibold' | 'bold' | 'figure' | 'figureBold' | 'mono';

const fontStyle = (font: CardFont) =>
  font === 'figure' || font === 'figureBold' || font === 'mono' ? Typography[font] : { fontFamily: FontFamily[font] };

type CardTextProps = TextProps & { color: string; font?: CardFont; size?: number };

/** Text on a card: its colour is always passed in, so no theme default can leak onto a bright face. */
export function CardText({ color, font = 'medium', size = 13, style, ...rest }: CardTextProps) {
  return <Text style={[fontStyle(font), { color, fontSize: size }, style]} {...rest} />;
}

/** A rupee amount on a card, in Fraunces with lighter paise. */
export function CardAmount({ paise, tokens, size, ...rest }: Omit<TextProps, 'children'> & { paise: number; tokens: CardContrastTokens; size: number }) {
  const { whole, fraction } = splitAmount(formatINR(paise));
  return (
    <CardText color={tokens.ink} font="figureBold" size={size} numberOfLines={1} {...rest}>
      {whole}
      {fraction ? <Text style={{ color: tokens.inkMuted }}>{fraction}</Text> : null}
    </CardText>
  );
}
