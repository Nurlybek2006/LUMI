import { memo, useMemo } from 'react';
import { Alert, Linking, Text, type StyleProp, type TextStyle } from 'react-native';
import { currentMessage as msg } from '@/localization/useLanguage';
import { parseRichText, safeWebUrl } from '@/utils/links';

export async function openWebLink(url: string): Promise<void> {
  const safe = safeWebUrl(url);
  if (!safe) { Alert.alert(msg('linkOpenFailed')); return; }
  try { await Linking.openURL(safe); } catch { Alert.alert(msg('linkOpenFailed'), safe); }
}

/** Read-only notebook text with bold/italic markers and tappable web links. */
export const FormattedText = memo(function FormattedText({ content, style, linkColor }: { content: string; style: StyleProp<TextStyle>; linkColor?: string }) {
  const segments = useMemo(() => parseRichText(content), [content]);
  return <Text style={style}>{segments.map((segment, index) => {
    const format: TextStyle | null = segment.bold ? { fontWeight: '700' } : segment.italic ? { fontStyle: 'italic' } : null;
    if (!segment.url) return <Text key={index} style={format}>{segment.text}</Text>;
    const url = segment.url;
    return <Text key={index} accessibilityRole="link" accessibilityHint={url} suppressHighlighting={false}
      onPress={() => { void openWebLink(url); }}
      style={[format, { textDecorationLine: 'underline' }, linkColor ? { color: linkColor } : null]}>{segment.text}</Text>;
  })}</Text>;
});
