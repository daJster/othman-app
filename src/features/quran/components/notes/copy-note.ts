/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Copies a note's body to the system clipboard.
 *
 * The note text is copied verbatim — author, ayah and timestamp are context
 * around the message, not part of what the reader selected to keep. The module
 * is loaded lazily so a development client built before `expo-clipboard` was
 * added reports a failed copy instead of crashing the notes page at import.
 */
export async function copyNoteText(text: string): Promise<boolean> {
  try {
    const Clipboard =
      require('expo-clipboard') as typeof import('expo-clipboard');
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}
