import { useEffect, useRef } from 'react';
import type { TextInput } from 'react-native';

/**
 * Focuses a field of a modal once it is open. Waits for the opening animation:
 * with autoFocus Android focuses the field but does not show the keyboard.
 *
 * Pass the field's current text as `selectText` to have it selected, so typing replaces it.
 * Not selectTextOnFocus: on Android it selects again on the next layout, after the first
 * typed character, and the second one overwrites it.
 */
export function useFocusOnOpen(open: boolean, selectText?: string) {
  const ref = useRef<TextInput>(null);
  const selectTextRef = useRef(selectText);
  selectTextRef.current = selectText;

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      ref.current?.focus();
      if (selectTextRef.current) ref.current?.setSelection(0, selectTextRef.current.length);
    }, 350);
    return () => clearTimeout(timer);
  }, [open]);

  return ref;
}
