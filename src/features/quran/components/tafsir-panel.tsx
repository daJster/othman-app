import { Column, Host, Picker } from '@expo/ui';
import { Button as PanelButton } from 'panelui-native/components/button';
import { ButtonGroup } from 'panelui-native/components/button-group';
import { useTranslation } from 'react-i18next';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import type { ContentBody, ContentType } from '@/core/types';
import { Button } from '@/ui/button';
import { Skeleton } from '@/ui/skeleton';
import { EmptyState, ErrorState } from '@/ui/states';
import { Text } from '@/ui/text';
import type { SelectedAyah } from '../ayah-content';
import { useTafsirPanel } from '../use-tafsir';

/**
 * Tafsir / e3rab / translation / surah-info panel.
 *
 * The four content types are one visible segmented row, so switching between
 * tafsir, e3rab, translation and surah information is one tap instead of a
 * picker that hides the choices. The source list stays a native `@expo/ui`
 * picker inside one `Host`, because it is a long list of books and benefits
 * from the platform control. Each content state is honest and local to the
 * selected source: skeleton while pending, retryable error, legitimate empty,
 * and ready text. The reader selection is never cleared by a content failure —
 * retry re-runs only this panel.
 *
 * Text is selectable and carries its own direction from the provider
 * (`book.language.direction`), so an English translation stays LTR inside the
 * Arabic reader and Arabic tafsir stays RTL inside an English one. Its scroll
 * area follows the window height instead of a fixed cap so small phones keep
 * the full text reachable.
 */
export type TafsirPanelProps = {
  ayah: SelectedAyah | null;
};

const TYPE_LABEL_KEY = {
  surah: 'reader.contentTypeSurah',
  tafsir: 'reader.contentTypeTafsir',
  e3rab: 'reader.contentTypeE3rab',
  translation: 'reader.contentTypeTranslation',
} as const satisfies Record<ContentType, string>;

const TYPES: readonly ContentType[] = [
  'tafsir',
  'e3rab',
  'translation',
  'surah',
];

const CONTENT_MAX_HEIGHT_RATIO = 0.55;
const CONTENT_MAX_HEIGHT_FLOOR = 200;
const CONTENT_MAX_HEIGHT_CEILING = 560;

function useContentMaxHeight() {
  const { height } = useWindowDimensions();

  return Math.round(
    Math.max(
      CONTENT_MAX_HEIGHT_FLOOR,
      Math.min(CONTENT_MAX_HEIGHT_CEILING, height * CONTENT_MAX_HEIGHT_RATIO),
    ),
  );
}

export function TafsirPanel({ ayah }: TafsirPanelProps) {
  const { t } = useTranslation();
  const panel = useTafsirPanel(ayah);

  if (ayah === null) {
    return (
      <Text variant="body" tone="muted" testID="tafsir-needs-selection">
        {t('reader.panelNeedsSelection')}
      </Text>
    );
  }

  const isBookType = panel.type !== 'surah';

  return (
    <View className="gap-3" testID="tafsir-panel">
      <ButtonGroup fullWidth size="sm" testID="tafsir-type">
        {TYPES.map((type) => {
          const selected = panel.type === type;
          const label = t(TYPE_LABEL_KEY[type]);

          return (
            <PanelButton
              key={type}
              variant={selected ? 'primary' : 'ghost'}
              className="min-h-11 min-w-0 px-2"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => panel.setType(type)}
              testID={`tafsir-type:${type}`}
            >
              {label}
            </PanelButton>
          );
        })}
      </ButtonGroup>

      {isBookType && panel.sources.state.status === 'ready' ? (
        <Host
          matchContents={{ vertical: true }}
          style={{ alignSelf: 'stretch' }}
        >
          <Column spacing={12}>
            <Picker
              selectedValue={panel.sourceId ?? -1}
              onValueChange={(value) => {
                if (typeof value === 'number' && value > 0) {
                  panel.setSourceId(value);
                }
              }}
              testID="tafsir-source"
            >
              {panel.sources.state.data.map((source) => (
                <Picker.Item
                  key={source.id}
                  label={
                    source.author
                      ? `${source.name} — ${source.author}`
                      : source.name
                  }
                  value={source.id}
                />
              ))}
            </Picker>
          </Column>
        </Host>
      ) : null}

      {isBookType ? (
        <BookContent panel={panel} />
      ) : (
        <SurahInformation panel={panel} />
      )}
    </View>
  );
}

function BookContent({ panel }: { panel: ReturnType<typeof useTafsirPanel> }) {
  const { t } = useTranslation();

  if (panel.sources.state.status === 'pending') {
    return <ContentLoading />;
  }

  if (panel.sources.state.status === 'error') {
    return (
      <View className="h-56">
        <ErrorState
          title={t('state.errorTitle')}
          description={t('state.errorDescription')}
          onRetry={panel.sources.state.retry}
          testID="tafsir-sources-error"
        />
      </View>
    );
  }

  if (panel.sources.state.status === 'empty') {
    return (
      <View className="gap-2" testID="tafsir-sources-empty">
        <Text variant="body" tone="muted">
          {t('reader.contentSourcesEmpty')}
        </Text>
        <Button
          variant="outline"
          size="sm"
          label={t('action.retry')}
          onPress={panel.retrySources}
          testID="tafsir-sources-retry"
        />
      </View>
    );
  }

  if (panel.content.state.status === 'pending') {
    return <ContentLoading />;
  }

  if (panel.content.state.status === 'error') {
    return (
      <View className="h-56">
        <ErrorState
          title={t('state.errorTitle')}
          description={t('state.errorDescription')}
          onRetry={panel.content.state.retry}
          testID="tafsir-error-state"
        />
      </View>
    );
  }

  if (panel.content.state.status === 'empty') {
    return (
      <EmptyState
        title={t('reader.contentEmptyTitle')}
        description={t('reader.contentEmptyDescription')}
        testID="tafsir-empty"
      />
    );
  }

  return <ContentText body={panel.content.state.data} />;
}

function ContentLoading() {
  const { t } = useTranslation();

  return (
    <View
      className="gap-2 py-1"
      accessibilityRole="progressbar"
      accessibilityLabel={t('action.loading')}
      testID="tafsir-loading"
    >
      <Skeleton className="h-4 w-full rounded-full" />
      <Skeleton className="h-4 w-[92%] rounded-full" />
      <Skeleton className="h-4 w-[80%] rounded-full" />
      <Skeleton className="h-4 w-[64%] rounded-full" />
    </View>
  );
}

function ContentText({ body }: { body: ContentBody }) {
  const maxHeight = useContentMaxHeight();

  if (body.status === 'empty') return null;

  return (
    <ScrollView style={{ maxHeight }} testID="tafsir-content">
      <Text
        variant="body"
        selectable
        className="leading-relaxed"
        style={{
          writingDirection: body.direction,
          textAlign: body.direction === 'rtl' ? 'right' : 'left',
        }}
      >
        {body.text}
      </Text>
    </ScrollView>
  );
}

function SurahInformation({
  panel,
}: {
  panel: ReturnType<typeof useTafsirPanel>;
}) {
  const { t } = useTranslation();
  const maxHeight = useContentMaxHeight();

  if (panel.surahInfo.state.status === 'pending') {
    return <ContentLoading />;
  }

  if (panel.surahInfo.state.status === 'error') {
    return (
      <View className="h-56">
        <ErrorState
          title={t('state.errorTitle')}
          description={t('state.errorDescription')}
          onRetry={panel.surahInfo.state.retry}
          testID="tafsir-error-state"
        />
      </View>
    );
  }

  if (panel.surahInfo.state.status === 'empty') {
    return (
      <EmptyState
        title={t('reader.contentEmptyTitle')}
        description={t('reader.contentEmptyDescription')}
        testID="tafsir-empty"
      />
    );
  }

  return (
    <ScrollView style={{ maxHeight }} testID="tafsir-surah-info">
      {panel.surahInfo.state.data.map((section) => (
        <View key={section.key} className="gap-1 py-1">
          <Text variant="subtitle">{section.title}</Text>
          <Text
            variant="body"
            selectable
            className="leading-relaxed"
            style={{ writingDirection: 'rtl', textAlign: 'right' }}
            testID={`tafsir-surah-section:${section.key}`}
          >
            {section.text}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
