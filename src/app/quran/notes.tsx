import { useLocalSearchParams } from 'expo-router';
import { parseQuranLink } from '@/features/quran/links';
import { NotesScreen } from '@/features/quran/notes/notes-screen';

/**
 * `/quran/notes?surah=2&ayah=255` — the selected ayah's notes page.
 *
 * The same three link parameters the reader accepts are parsed by the same
 * parser, so an invalid link is refused instead of opening notes for an ayah
 * that does not exist. The reader pushes this page with the selected surah and
 * ayah; a shared or deep link resolves from the catalog on its own.
 */
export default function QuranNotesRoute() {
  const params = useLocalSearchParams<{
    page?: string;
    surah?: string;
    ayah?: string;
  }>();
  const link = parseQuranLink(params);
  const position =
    link.kind === 'link' ? link : { page: null, surah: null, ayah: null };

  return <NotesScreen surah={position.surah} ayah={position.ayah} />;
}
