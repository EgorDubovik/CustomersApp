import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  StyleSheet,
  ActivityIndicator,
  View,
  Text,
  TextInput,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { API_URL } from '@/constants/Config';
import { useColorScheme } from '@/components/useColorScheme';
import { useRefreshControlKey } from '@/hooks/useRefreshControlKey';
import { callsPalette, callsStyles } from '@/components/calls/styles';

interface ICustomer {
  id: number;
  name: string;
  phone: string;
  email: string;
  addresses?: any[];
  created_at?: string;
  createdAt?: string;
}

const getAvatarGradient = (name: string, isDark: boolean): [string, string] => {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % 5;
  
  const gradientsLight: [string, string][] = [
    ['#818CF8', '#A78BFA'], // Indigo -> Purple
    ['#34D399', '#2DD4BF'], // Emerald -> Teal
    ['#FB7185', '#F472B6'], // Rose -> Pink
    ['#FBBF24', '#F97316'], // Amber -> Orange
    ['#38BDF8', '#60A5FA'], // Sky -> Blue
  ];
  
  const gradientsDark: [string, string][] = [
    ['#4F46E5', '#7C3AED'],
    ['#059669', '#0D9488'],
    ['#E11D48', '#DB2777'],
    ['#D97706', '#EA580C'],
    ['#0284C7', '#2563EB'],
  ];
  
  return isDark ? gradientsDark[index] : gradientsLight[index];
};

const getRelativeTime = (dateString?: string) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return '';
  
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  
  if (diffSecs < 60) {
    return 'Just now';
  } else if (diffMins < 60) {
    return `${diffMins}m ago`;
  } else if (diffHours < 24) {
    return `${diffHours}h ago`;
  } else if (diffDays === 1) {
    return 'Yesterday';
  } else if (diffDays < 7) {
    return `${diffDays}d ago`;
  } else if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return `${weeks}w ago`;
  } else if (diffDays < 365) {
    const months = Math.floor(diffDays / 30);
    return `${months}mo ago`;
  } else {
    const years = Math.floor(diffDays / 365);
    return `${years}y ago`;
  }
};

export default function CustomersScreen() {
  const { token } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const c = isDark ? callsPalette.dark : callsPalette.light;

  const [customers, setCustomers] = useState<ICustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [refreshing, setRefreshing] = useState(false);
  const refreshKey = useRefreshControlKey();
  const abortControllerRef = useRef<AbortController | null>(null);
  const searchRef = useRef('');
  searchRef.current = searchQuery;
  const firstFocus = useRef(true);

  const fetchCustomers = useCallback(async (search: string = '') => {
    if (!token) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    setLoading(true);
    setError('');

    try {
      const query = search ? `?search=${encodeURIComponent(search)}` : '?limit=50';
      const response = await fetch(`${API_URL}/customers${query}`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
        },
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok) {
        throw new Error(`Server returned status code ${response.status}`);
      }

      const data = await response.json();
      setCustomers(data.data || data || []);
    } catch (err: any) {
      if (err.name === 'AbortError') {
        console.log('Fetch aborted');
      } else {
        console.error(err);
        setError(err.message || 'An error occurred while fetching customers.');
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (searchQuery.trim().length > 0 && searchQuery.trim().length < 3) {
      // Do nothing if search query is 1 or 2 characters
      return;
    }

    const handler = setTimeout(() => {
      fetchCustomers(searchQuery.trim());
    }, 500);

    return () => {
      clearTimeout(handler);
    };
  }, [searchQuery, fetchCustomers]);

  // Coming back to the tab (e.g. after creating a customer) shows the fresh list
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      const q = searchRef.current.trim();
      if (q.length === 0 || q.length >= 3) fetchCustomers(q);
    }, [fetchCustomers]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    const q = searchQuery.trim();
    await fetchCustomers(q.length >= 3 ? q : '');
    setRefreshing(false);
  };

  const renderItem = ({ item }: { item: ICustomer }) => {
    const initials = item.name
      .split(' ')
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || '?';

    const avatarGradient = getAvatarGradient(item.name, isDark);
    const dateStr = item.created_at || item.createdAt;
    const relativeTime = getRelativeTime(dateStr);

    return (
      <Pressable
        onPress={() => router.push(`/customer/${item.id}`)}
        style={({ pressed }) => [
          styles.card,
          { backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
          pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
        ]}
      >
        <View style={styles.cardHeader}>
          <LinearGradient
            colors={avatarGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.avatar}
          >
            <Text style={styles.avatarText}>{initials}</Text>
          </LinearGradient>
          
          <View style={styles.headerInfo}>
            <Text style={[styles.cardTitle, { color: c.text }]} numberOfLines={1} ellipsizeMode="tail">
              {item.name}
            </Text>
            
            {item.phone ? (
              <View style={styles.infoRow}>
                <SymbolView
                  name={{ ios: 'phone.fill', android: 'phone', web: 'phone' }}
                  size={12}
                  tintColor={c.textMuted}
                />
                <Text style={[styles.infoText, { color: c.textMuted }]} numberOfLines={1}>
                  {item.phone}
                </Text>
              </View>
            ) : null}

            {item.email ? (
              <View style={styles.infoRow}>
                <SymbolView
                  name={{ ios: 'envelope.fill', android: 'email', web: 'email' }}
                  size={12}
                  tintColor={c.textMuted}
                />
                <Text style={[styles.infoText, { color: c.textMuted }]} numberOfLines={1}>
                  {item.email}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {item.addresses && item.addresses.length > 0 && item.addresses[0]?.full ? (
          <View style={styles.addressContainer}>
            <SymbolView
              name={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' }}
              size={12}
              tintColor={c.textMuted}
            />
            <Text style={[styles.addressText, { color: c.textMuted }]} numberOfLines={2}>
              {item.addresses[0].full}
            </Text>
          </View>
        ) : null}

        {relativeTime ? (
          <View style={styles.cardFooter}>
            <Text style={[styles.timeText, { color: c.textFaint }]}>
              Created {relativeTime.toLowerCase()}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      {/* Header + search (unified with Calls & Chat) */}
      <View style={callsStyles.searchWrap}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityLabel="Back"
              style={({ pressed }) => [callsStyles.headerIconBtn, { backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder }, pressed && { opacity: 0.6 }]}
            >
              <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }} size={18} tintColor={c.text} />
            </Pressable>
            <Text style={{ fontSize: 26, fontWeight: '800', color: c.text }}>Customers</Text>
          </View>
          <Pressable
            onPress={() => router.push('/customer/create')}
            hitSlop={8}
            accessibilityLabel="Add customer"
            style={({ pressed }) => [callsStyles.headerIconBtn, { backgroundColor: c.primary }, pressed && { opacity: 0.6 }]}
          >
            <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} size={19} tintColor="#fff" />
          </Pressable>
        </View>
        <View style={[callsStyles.searchInputRow, { backgroundColor: c.card, borderColor: c.cardBorder }]}>
          <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} size={16} tintColor={c.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search customers"
            placeholderTextColor={c.textFaint}
            autoCapitalize="none"
            autoCorrect={false}
            style={[callsStyles.searchInput, { color: c.text }]}
          />
          {loading && searchQuery.length > 0 ? (
            <ActivityIndicator size="small" color={c.primary} />
          ) : searchQuery.length > 0 ? (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }} size={16} tintColor={c.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.listContainer}>
        {loading && customers.length === 0 ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={c.primary} />
          </View>
        ) : error ? (
          <View style={styles.centerContainer}>
            <SymbolView
              name={{ ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' }}
              size={50}
              tintColor={c.danger}
              style={{ marginBottom: 16 }}
            />
            <Text style={[styles.errorTitle, { color: c.danger }]}>Error</Text>
            <Text style={[styles.errorSubtitle, { color: c.textMuted }]}>{error}</Text>
          </View>
        ) : customers.length === 0 ? (
          <View style={styles.centerContainer}>
            <SymbolView name={{ ios: 'person.3', android: 'people', web: 'people' }} size={40} tintColor={c.textFaint} style={{ marginBottom: 8 }} />
            <Text style={[styles.emptyText, { color: c.textMuted }]}>No customers found.</Text>
          </View>
        ) : (
          <FlatList
            data={customers}
            keyExtractor={(item) => item.id.toString()}
            renderItem={renderItem}
            contentContainerStyle={[styles.flatListContent, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}
            keyboardDismissMode="on-drag"
            refreshControl={<RefreshControl key={refreshKey} refreshing={refreshing} onRefresh={onRefresh} tintColor={c.primary} />}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContainer: {
    flex: 1,
  },
  flatListContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 24,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.02,
        shadowRadius: 8,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
      },
    }),
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  headerInfo: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 3,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 8,
  },
  timeText: {
    fontSize: 11,
    fontWeight: '500',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  infoText: {
    fontSize: 13,
    marginLeft: 6,
    flex: 1,
  },
  addressContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 2,
  },
  addressText: {
    fontSize: 13,
    marginLeft: 6,
    flex: 1,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  errorSubtitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 15,
    fontWeight: '500',
  },
});
