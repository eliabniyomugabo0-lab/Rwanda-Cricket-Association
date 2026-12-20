import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { Chip, Searchbar, Text } from 'react-native-paper';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/states';
import { getSupabase } from '@/lib/supabase';
import { layout, type RcaColors } from '@/lib/theme';
import { useRcaTheme } from '@/lib/theme-context';
import { INVENTORY_CONDITION_LABELS, formatNumber } from '@rca/shared';

/**
 * Inventory (FR-05) — read-only stock view for mobile: what we have, how
 * much, and what is running low. Movements are recorded on the web app.
 */

interface InventoryRow {
  id: string;
  code: string;
  name: string;
  unit: string;
  quantity: number;
  minimum_stock: number;
  condition: string;
  location: string | null;
}

async function loadItems(): Promise<InventoryRow[]> {
  const { data, error } = await getSupabase()
    .from('inventory_items')
    .select('id, code, name, unit, quantity, minimum_stock, condition, location')
    .eq('is_active', true)
    .order('name', { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as InventoryRow[];
}

export default function InventoryScreen() {
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const { colors } = useRcaTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const query = useQuery({ queryKey: ['inventory'], queryFn: loadItems });

  const items = (query.data ?? []).filter((item) => {
    const needle = search.trim().toLowerCase();
    const matchesSearch =
      !needle ||
      item.name.toLowerCase().includes(needle) ||
      item.code.toLowerCase().includes(needle);
    const matchesLow = !lowOnly || (item.minimum_stock > 0 && item.quantity <= item.minimum_stock);
    return matchesSearch && matchesLow;
  });

  if (query.isLoading) return <ListSkeleton />;

  if (query.isError) {
    return (
      <View style={styles.statePad}>
        <ErrorState
          description={query.error instanceof Error ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        />
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.controls}>
        <Searchbar
          placeholder="Search name or code"
          value={search}
          onChangeText={setSearch}
          style={styles.search}
          inputStyle={styles.searchInput}
          accessibilityLabel="Search inventory"
        />
        <Chip
          selected={lowOnly}
          onPress={() => setLowOnly((value) => !value)}
          style={styles.chip}
          selectedColor={colors.primary}
          showSelectedCheck={false}
        >
          Low stock
        </Chip>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />
        }
        ListEmptyComponent={
          <EmptyState
            title={lowOnly || search ? 'No items match' : 'No inventory yet'}
            description={
              lowOnly || search
                ? 'Clear the search or filter to see everything.'
                : 'Items will appear once stock is recorded.'
            }
          />
        }
        renderItem={({ item }) => {
          const low = item.minimum_stock > 0 && item.quantity <= item.minimum_stock;
          return (
            <View style={[styles.row, low && styles.rowLow]}>
              <View style={styles.rowMain}>
                <View style={styles.rowTop}>
                  <Text variant="titleSmall" numberOfLines={1} style={styles.itemName}>
                    {item.name}
                  </Text>
                  {low && (
                    <Text variant="labelSmall" style={styles.lowBadge}>
                      LOW
                    </Text>
                  )}
                </View>
                <Text variant="labelSmall" style={styles.code}>
                  {item.code}
                  {item.location ? ` · ${item.location}` : ''}
                </Text>
              </View>
              <View style={styles.rowQty}>
                <Text variant="titleSmall" style={low ? styles.qtyLow : styles.qty}>
                  {formatNumber(item.quantity)}
                  <Text variant="labelSmall" style={styles.qtyUnit}>
                    {' '}
                    {item.unit}
                  </Text>
                </Text>
                <Text variant="labelSmall" style={styles.min}>
                  min {formatNumber(item.minimum_stock)}
                </Text>
                <Text variant="labelSmall" style={styles.code}>
                  {INVENTORY_CONDITION_LABELS[item.condition as keyof typeof INVENTORY_CONDITION_LABELS] ?? item.condition}
                </Text>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

const createStyles = (colors: RcaColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  statePad: { padding: layout.pagePadding },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: layout.spacing[2],
    paddingHorizontal: layout.pagePadding,
    paddingVertical: layout.spacing[3],
  },
  search: { flex: 1, backgroundColor: colors.surface, borderRadius: layout.radius.md },
  searchInput: { fontSize: 14 },
  chip: { backgroundColor: colors.muted },
  list: {
    paddingHorizontal: layout.pagePadding,
    paddingBottom: layout.spacing[6],
    gap: layout.spacing[2],
    flexGrow: 1,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: layout.spacing[3],
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.radius.lg,
    padding: layout.spacing[3],
  },
  rowLow: { borderColor: colors.warning, backgroundColor: colors.warningBg },
  rowMain: { flex: 1, gap: 2 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: layout.spacing[2] },
  itemName: { color: colors.text, fontWeight: '600', flexShrink: 1 },
  lowBadge: { color: colors.warning, fontWeight: '800', letterSpacing: 0.6 },
  code: { color: colors.textMuted },
  rowQty: { alignItems: 'flex-end', gap: 2 },
  qty: { color: colors.text, fontWeight: '700' },
  qtyLow: { color: colors.warning, fontWeight: '700' },
  qtyUnit: { color: colors.textMuted, fontWeight: '400' },
  min: { color: colors.textMuted },
});
