import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { Input } from 'panelui-native/components/input';
import { Popover } from 'panelui-native/components/popover';
import type { Group } from '@/core/types';
import { useDirection } from '@/i18n';
import { Button, ButtonText } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Pressable } from '@/ui/pressable';
import { Spinner } from '@/ui/spinner';
import { Text } from '@/ui/text';

/**
 * The halqa selector for shared notes.
 *
 * A reader may belong to several groups, and each group has its own shared
 * list. The trigger names the active halqa and opens an anchored dropdown, not
 * a side drawer: the list appears under the control, so the reader never loses
 * sight of the notes they are switching between.
 *
 * The dropdown is searchable. Typing waits for a short debounce before the
 * filtered list replaces the old one, and the waiting frame shows a spinner
 * instead of flickering stale options. Longer lists page in lazily as the
 * list is scrolled toward its end, with a small loading row for the next page.
 */
export type GroupSwitcherProps = {
  groups: readonly Group[];
  activeGroupId: string;
  onSelect: (groupId: string) => void;
  /** Overrides the trigger label; defaults to the active group's name. */
  label?: string;
  /** Overrides the dropdown heading. */
  title?: string;
  testID?: string;
};

const SEARCH_DEBOUNCE_MS = 350;
const LOAD_MORE_DELAY_MS = 320;
const PAGE_SIZE = 4;
const LOAD_MORE_DISTANCE = 32;

export function GroupSwitcher({
  groups,
  activeGroupId,
  onSelect,
  label,
  title,
  testID = 'notes-org-switcher',
}: GroupSwitcherProps) {
  const { t } = useTranslation();
  const { language } = useDirection();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = groups.find((group) => group.id === activeGroupId) ?? null;
  const activeName = active
    ? language === 'ar'
      ? (active.nameAr ?? active.name)
      : active.name
    : '';

  const clearTimers = () => {
    if (searchTimer.current !== null) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
    if (moreTimer.current !== null) {
      clearTimeout(moreTimer.current);
      moreTimer.current = null;
    }
  };

  useEffect(() => clearTimers, []);

  const resetSearch = () => {
    clearTimers();
    setQuery('');
    setDebouncedQuery('');
    setSearching(false);
    setVisibleCount(PAGE_SIZE);
    setLoadingMore(false);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    resetSearch();
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setSearching(true);
    if (searchTimer.current !== null) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setDebouncedQuery(value.trim());
      setVisibleCount(PAGE_SIZE);
      setSearching(false);
      searchTimer.current = null;
    }, SEARCH_DEBOUNCE_MS);
  };

  const filteredGroups = useMemo(() => {
    const needle = debouncedQuery.toLocaleLowerCase();
    if (!needle) return groups;

    return groups.filter((group) =>
      [
        group.name,
        group.nameAr ?? '',
        group.description,
        group.descriptionAr ?? '',
      ].some((value) => value.toLocaleLowerCase().includes(needle)),
    );
  }, [debouncedQuery, groups]);

  const visibleGroups = filteredGroups.slice(0, visibleCount);
  const hasMore = visibleCount < filteredGroups.length;

  const loadMore = () => {
    if (loadingMore || !hasMore || searching) return;

    setLoadingMore(true);
    if (moreTimer.current !== null) clearTimeout(moreTimer.current);
    moreTimer.current = setTimeout(() => {
      setVisibleCount((count) => count + PAGE_SIZE);
      setLoadingMore(false);
      moreTimer.current = null;
    }, LOAD_MORE_DELAY_MS);
  };

  const handleListScroll = (event: {
    nativeEvent: {
      contentOffset: { y: number };
      contentSize: { height: number };
      layoutMeasurement: { height: number };
    };
  }) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;

    if (
      contentOffset.y + layoutMeasurement.height >=
      contentSize.height - LOAD_MORE_DISTANCE
    ) {
      loadMore();
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger>
        <Button
          variant="outline"
          size="sm"
          className="w-full justify-between"
          accessibilityLabel={t('reader.notesOrganizationButton')}
          testID={testID}
        >
          <View className="min-w-0 flex-row items-center gap-2">
            <Icon name="layers" size={15} tone="muted" />
            <ButtonText variant="outline" size="sm" className="shrink">
              {label ?? activeName}
            </ButtonText>
          </View>
          <Icon name="chevron-down" size={15} tone="muted" />
        </Button>
      </Popover.Trigger>

      <Popover.Content
        placement="bottom"
        align="start"
        width="trigger"
        minWidth={280}
        maxHeight={360}
        offset={6}
        className="gap-2 p-3"
        testID="notes-org-dropdown"
      >
        <View className="gap-1.5">
          <Text variant="caption" tone="muted">
            {title ?? t('reader.notesOrganizationsTitle')}
          </Text>
          <Input
            value={query}
            onChangeText={handleQueryChange}
            placeholder={t('reader.notesSearchHalqa')}
            accessibilityLabel={t('reader.notesSearchHalqa')}
            autoCorrect={false}
            startContent={<Icon name="search" size={16} tone="muted" />}
            className="rounded-full"
            testID="notes-org-search"
          />
        </View>

        {searching ? (
          <View
            className="min-h-28 items-center justify-center gap-2 py-4"
            testID="notes-halqa-searching"
          >
            <Spinner size="sm" label={t('reader.notesHalqaSearching')} />
            <Text variant="caption" tone="muted">
              {t('reader.notesHalqaSearching')}
            </Text>
          </View>
        ) : filteredGroups.length === 0 ? (
          <View className="min-h-28 items-center justify-center px-2 py-4">
            <Text
              variant="caption"
              tone="muted"
              className="text-center"
              testID="notes-halqa-empty"
            >
              {t('reader.notesHalqaEmpty')}
            </Text>
          </View>
        ) : (
          <ScrollView
            className="max-h-48"
            bounces={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            onScroll={handleListScroll}
            scrollEventThrottle={16}
            testID="notes-org-list"
          >
            <View className="gap-1">
              {visibleGroups.map((group) => {
                const selected = group.id === activeGroupId;
                const name =
                  language === 'ar' ? (group.nameAr ?? group.name) : group.name;

                return (
                  <Pressable
                    key={group.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={name}
                    onPress={() => {
                      onSelect(group.id);
                      setOpen(false);
                    }}
                    className="min-h-11 flex-row items-center gap-3 rounded-panel px-2 py-2 active:bg-foreground/5"
                    testID={`notes-org-option:${group.id}`}
                  >
                    <Icon
                      name={
                        group.role === 'leader' ? 'graduation-cap' : 'users'
                      }
                      size={17}
                      tone={selected ? 'primary' : 'muted'}
                    />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="body" numberOfLines={1} className="shrink">
                        {name}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {`${t(
                          group.role === 'leader'
                            ? 'account.group.leader'
                            : 'account.group.member',
                        )} · ${t('account.group.memberCount', {
                          count: group.memberCount,
                        })}`}
                      </Text>
                    </View>
                    {selected ? (
                      <Icon name="check" size={16} tone="primary" />
                    ) : null}
                  </Pressable>
                );
              })}

              {loadingMore ? (
                <View
                  className="items-center justify-center gap-2 py-3"
                  testID="notes-halqa-loading-more"
                >
                  <Spinner
                    size="sm"
                    label={t('reader.notesHalqaLoadingMore')}
                  />
                  <Text variant="caption" tone="muted">
                    {t('reader.notesHalqaLoadingMore')}
                  </Text>
                </View>
              ) : null}
            </View>
          </ScrollView>
        )}
      </Popover.Content>
    </Popover>
  );
}
