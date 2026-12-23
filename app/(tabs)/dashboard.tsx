import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import { useRefreshControlKey } from '@/hooks/useRefreshControlKey';
import { BarChartCard } from '@/components/dashboard/BarChartCard';
import {
  CHART_COLORS,
  computePeriodDelta,
  DASHBOARD_PERIODS,
  DashboardPeriod,
  DashboardResponse,
  formatBestDate,
  formatCurrency,
} from '@/components/dashboard/types';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SEVEN_WEEKS_LABELS = ['W-6', 'W-5', 'W-4', 'W-3', 'W-2', 'Last', 'Now'];

export default function DashboardScreen() {
  const { token, isStaff } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isDark = useColorScheme() === 'dark';
  const refreshKey = useRefreshControlKey();

  const [period, setPeriod] = useState<DashboardPeriod>('30d');
  const [periodLoading, setPeriodLoading] = useState(false);
  const [expandedAlert, setExpandedAlert] = useState<'noInvoice' | 'unpaid' | null>(null);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const hasLoadedRef = useRef(false);
  const periodRef = useRef<DashboardPeriod>('30d');
  periodRef.current = period;

  const bg = isDark ? '#000000' : '#f1f5f9';
  const cardBg = isDark ? '#18181b' : '#ffffff';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const textColor = isDark ? '#f8fafc' : '#0f172a';
  const mutedColor = isDark ? '#94a3b8' : '#64748b';
  const faintColor = isDark ? '#71717a' : '#94a3b8';
  const dividerColor = isDark ? '#27272a' : '#e2e8f0';
  const primary = isDark ? '#60a5fa' : '#2563eb';
  const success = isDark ? '#34d399' : '#16a34a';

  const fetchDashboard = useCallback(
    async (quiet = false, targetPeriod?: DashboardPeriod) => {
      if (!token) return;
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const effectivePeriod = targetPeriod ?? periodRef.current;
      if (!quiet) setLoading(true);
      setError('');

      try {
        const res = await fetch(`${API_URL}/dashboard?period=${effectivePeriod}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Server returned status code ${res.status}`);
        const json = (await res.json()) as DashboardResponse;
        setData(json);
        hasLoadedRef.current = true;
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Dashboard fetch error:', err);
          setError(err?.message || 'Failed to load dashboard');
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
          setPeriodLoading(false);
        }
      }
    },
    [token],
  );

  const handleSelectPeriod = (next: DashboardPeriod) => {
    if (next === period) return;
    setPeriod(next);
    setPeriodLoading(true);
    fetchDashboard(true, next);
  };

  useFocusEffect(
    useCallback(() => {
      fetchDashboard(hasLoadedRef.current);
      return () => {
        if (abortRef.current) abortRef.current.abort();
      };
    }, [fetchDashboard]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchDashboard(true);
    setRefreshing(false);
  };

  const mainStat = data?.mainStat;
  const revenueGoal = data?.revenueGoal;
  const utilization = data?.utilization;
  const alerts = data?.alerts;
  const activePeriodLabel =
    data?.periodLabel || DASHBOARD_PERIODS.find((p) => p.key === period)?.label || 'Last 30 Days';
  const activePeriodShort = period === 'ytd' ? 'YTD' : period;
  const newCustomersCount =
    typeof data?.newCustomersInPeriod === 'number'
      ? data.newCustomersInPeriod
      : data?.newCustomersLast30Days;
  const jobsCountForPeriod =
    typeof data?.jobsForPeriod === 'number' ? data.jobsForPeriod : data?.jobsForLast30Days;

  const hasAdminJobStats =
    jobsCountForPeriod !== undefined ||
    data?.jobsForLastWeek !== undefined ||
    data?.jobsAverageForDay !== undefined ||
    data?.repeatCustomerRate !== undefined;

  const totalAlertCount =
    (alerts?.doneWithoutInvoice.count || 0) + (alerts?.unpaidInvoices.count || 0);

  const paymentSplit = (data?.paymentMethodsSplit || [])
    .slice()
    .sort((a, b) => b.amount - a.amount);
  const paymentTotal = paymentSplit.reduce((sum, p) => sum + (p.amount || 0), 0);

  const techPerf = (data?.techPerformance || [])
    .slice()
    .sort((a, b) => b.totalCollected - a.totalCollected);

  const warningColor = isDark ? '#fbbf24' : '#d97706';
  const dangerColor = isDark ? '#f87171' : '#dc2626';

  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top }}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: textColor }]}>Dashboard</Text>
      </View>

      {loading && !data ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={primary} />
        </View>
      ) : error && !data ? (
        <View style={styles.center}>
          <SymbolView
            name={{ ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' }}
            size={42}
            tintColor="#ef4444"
          />
          <Text style={[styles.errorTitle, { color: textColor }]}>Failed to load dashboard</Text>
          <Text style={[styles.errorSubtitle, { color: mutedColor }]}>{error}</Text>
          <Pressable
            onPress={() => fetchDashboard(false)}
            style={({ pressed }) => [styles.retryBtn, { backgroundColor: primary }, pressed && { opacity: 0.8 }]}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              key={refreshKey}
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={primary}
            />
          }
        >
          {/* ─── Customers entry card (Admin & Dispatcher only) ─── */}
          {isStaff && (
            <Pressable
              onPress={() => router.push('/customers' as any)}
              style={({ pressed }) => [
                styles.customersCard,
                { backgroundColor: cardBg, borderColor: cardBorder },
                pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] },
              ]}
            >
              <View style={[styles.customersIcon, { backgroundColor: isDark ? 'rgba(96,165,250,0.16)' : 'rgba(37,99,235,0.1)' }]}>
                <SymbolView
                  name={{ ios: 'person.3.fill', android: 'people', web: 'people' }}
                  size={20}
                  tintColor={primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.customersLabel, { color: mutedColor }]}>Customers</Text>
                <View style={styles.customersCountRow}>
                  <Text style={[styles.customersCount, { color: textColor }]}>
                    {typeof data?.totalCustomers === 'number'
                      ? data.totalCustomers.toLocaleString('en-US')
                      : '—'}
                  </Text>
                  {typeof newCustomersCount === 'number' && (
                    <View
                      style={[
                        styles.newBadge,
                        { backgroundColor: isDark ? 'rgba(52,211,153,0.16)' : 'rgba(22,163,74,0.1)' },
                      ]}
                    >
                      <Text style={[styles.newBadgeText, { color: success }]}>
                        +{newCustomersCount} {period === 'ytd' ? 'YTD' : `in ${activePeriodShort}`}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                size={15}
                tintColor={faintColor}
              />
            </Pressable>
          )}

          {/* ─── Quick Actions ─── */}
          <View style={styles.quickActionsRow}>
            <Pressable
              onPress={() => router.push('/appointment/create' as any)}
              style={({ pressed }) => [
                styles.quickActionBtn,
                { backgroundColor: primary, borderColor: primary },
                pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
              ]}
            >
              <SymbolView
                name={{ ios: 'calendar.badge.plus', android: 'event', web: 'event' }}
                size={16}
                tintColor="#ffffff"
              />
              <Text style={[styles.quickActionText, { color: '#ffffff' }]} numberOfLines={1}>
                {isStaff ? 'Appointment' : 'New Appointment'}
              </Text>
            </Pressable>

            {isStaff && (
              <>
                <Pressable
                  onPress={() => router.push('/customer/create' as any)}
                  style={({ pressed }) => [
                    styles.quickActionBtn,
                    { backgroundColor: cardBg, borderColor: cardBorder },
                    pressed && { opacity: 0.75, transform: [{ scale: 0.98 }] },
                  ]}
                >
                  <SymbolView
                    name={{ ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }}
                    size={16}
                    tintColor={primary}
                  />
                  <Text style={[styles.quickActionText, { color: textColor }]} numberOfLines={1}>
                    Customer
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => router.push('/calls/dialer' as any)}
                  style={({ pressed }) => [
                    styles.quickActionBtn,
                    { backgroundColor: cardBg, borderColor: cardBorder },
                    pressed && { opacity: 0.75, transform: [{ scale: 0.98 }] },
                  ]}
                >
                  <SymbolView
                    name={{ ios: 'phone.fill', android: 'call', web: 'call' }}
                    size={15}
                    tintColor={success}
                  />
                  <Text style={[styles.quickActionText, { color: textColor }]} numberOfLines={1}>
                    Dialer
                  </Text>
                </Pressable>
              </>
            )}
          </View>

          {/* ─── Actionable Alerts (Admin & Dispatcher only) ─── */}
          {isStaff && alerts && totalAlertCount > 0 && (
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <SymbolView
                    name={{ ios: 'exclamationmark.circle.fill', android: 'error', web: 'error' }}
                    size={16}
                    tintColor={warningColor}
                  />
                  <Text style={[styles.sectionTitleInline, { color: textColor }]}>Needs attention</Text>
                </View>
                <View style={[styles.alertCountPill, { backgroundColor: isDark ? 'rgba(251,191,36,0.16)' : 'rgba(217,119,6,0.12)' }]}>
                  <Text style={[styles.alertCountText, { color: warningColor }]}>{totalAlertCount}</Text>
                </View>
              </View>

              {alerts.doneWithoutInvoice.count > 0 && (
                <View>
                  <Pressable
                    onPress={() => setExpandedAlert((v) => (v === 'noInvoice' ? null : 'noInvoice'))}
                    style={({ pressed }) => [styles.alertRow, pressed && { opacity: 0.7 }]}
                  >
                    <View style={[styles.alertDot, { backgroundColor: warningColor }]} />
                    <Text style={[styles.alertRowText, { color: textColor }]} numberOfLines={1}>
                      Done without invoice (90d)
                    </Text>
                    <Text style={[styles.alertRowCount, { color: warningColor }]}>
                      {alerts.doneWithoutInvoice.count}
                    </Text>
                    <SymbolView
                      name={{
                        ios: expandedAlert === 'noInvoice' ? 'chevron.up' : 'chevron.down',
                        android: expandedAlert === 'noInvoice' ? 'expand_less' : 'expand_more',
                        web: 'expand_more',
                      }}
                      size={14}
                      tintColor={faintColor}
                    />
                  </Pressable>
                  {expandedAlert === 'noInvoice' && (
                    <View style={[styles.alertItemsWrap, { borderTopColor: dividerColor }]}>
                      {alerts.doneWithoutInvoice.items.map((item) => (
                        <Pressable
                          key={`ni-${item.jobId}`}
                          onPress={() => router.push(`/appointment/${item.appointmentId}` as any)}
                          style={({ pressed }) => [styles.alertItem, pressed && { opacity: 0.65 }]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.alertItemName, { color: textColor }]} numberOfLines={1}>
                              {item.customerName}
                            </Text>
                            <Text style={[styles.alertItemMeta, { color: mutedColor }]}>
                              Job #{item.jobId} · Done {formatBestDate(item.completedAt)}
                            </Text>
                          </View>
                          <SymbolView
                            name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                            size={13}
                            tintColor={faintColor}
                          />
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              )}

              {alerts.unpaidInvoices.count > 0 && (
                <View
                  style={
                    alerts.doneWithoutInvoice.count > 0
                      ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: dividerColor }
                      : undefined
                  }
                >
                  <Pressable
                    onPress={() => setExpandedAlert((v) => (v === 'unpaid' ? null : 'unpaid'))}
                    style={({ pressed }) => [styles.alertRow, pressed && { opacity: 0.7 }]}
                  >
                    <View style={[styles.alertDot, { backgroundColor: dangerColor }]} />
                    <Text style={[styles.alertRowText, { color: textColor }]} numberOfLines={1}>
                      Unpaid invoices &gt; 7d
                    </Text>
                    <Text style={[styles.alertRowCount, { color: dangerColor }]}>
                      {alerts.unpaidInvoices.count}
                    </Text>
                    <SymbolView
                      name={{
                        ios: expandedAlert === 'unpaid' ? 'chevron.up' : 'chevron.down',
                        android: expandedAlert === 'unpaid' ? 'expand_less' : 'expand_more',
                        web: 'expand_more',
                      }}
                      size={14}
                      tintColor={faintColor}
                    />
                  </Pressable>
                  {expandedAlert === 'unpaid' && (
                    <View style={[styles.alertItemsWrap, { borderTopColor: dividerColor }]}>
                      {alerts.unpaidInvoices.items.map((item) => (
                        <Pressable
                          key={`up-${item.invoiceId}`}
                          disabled={!item.appointmentId}
                          onPress={() =>
                            item.appointmentId && router.push(`/appointment/${item.appointmentId}` as any)
                          }
                          style={({ pressed }) => [styles.alertItem, pressed && { opacity: 0.65 }]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.alertItemName, { color: textColor }]} numberOfLines={1}>
                              {item.customerName}
                            </Text>
                            <Text style={[styles.alertItemMeta, { color: mutedColor }]}>
                              Invoice #{item.invoiceId} · Sent {formatBestDate(item.sentAt)}
                            </Text>
                          </View>
                          {!!item.appointmentId && (
                            <SymbolView
                              name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                              size={13}
                              tintColor={faintColor}
                            />
                          )}
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          {/* ─── Revenue KPIs (2×2) ─── */}
          {mainStat && (
            <View style={styles.kpiGrid}>
              <KpiCard
                label="Today"
                value={formatCurrency(mainStat.sumCurrentDay)}
                rawValue={mainStat.sumCurrentDay}
                previous={mainStat.sumPrevDay}
                compareLabel="vs yesterday"
                footnote={
                  mainStat.bestDay
                    ? `Best: ${formatCurrency(mainStat.bestDay.amount)} (${formatBestDate(mainStat.bestDay.date)})`
                    : undefined
                }
                isDark={isDark}
              />
              <KpiCard
                label="Current week"
                value={formatCurrency(mainStat.sumCurrentWeek)}
                rawValue={mainStat.sumCurrentWeek}
                previous={mainStat.sumPrevWeekToDate}
                compareLabel="vs last wk"
                footnote={
                  mainStat.bestWeek
                    ? `Best: ${formatCurrency(mainStat.bestWeek.amount)} (${formatBestDate(mainStat.bestWeek.date)})`
                    : undefined
                }
                isDark={isDark}
              />
              <KpiCard
                label="Current month"
                value={formatCurrency(mainStat.sumCurrentMonth)}
                rawValue={mainStat.sumCurrentMonth}
                previous={mainStat.sumPrevMonthToDate}
                compareLabel="vs last mo"
                footnote={
                  mainStat.bestMonth
                    ? `Best: ${formatCurrency(mainStat.bestMonth.amount)} (${formatBestDate(mainStat.bestMonth.date, true)})`
                    : undefined
                }
                isDark={isDark}
              />
              <KpiCard
                label="Avg month"
                value={formatCurrency(mainStat.averageMonth)}
                rawValue={mainStat.averageMonth}
                previous={mainStat.prevAverageMonth}
                compareLabel="vs prior 12m"
                footnote="Last 12 months average"
                isDark={isDark}
              />
            </View>
          )}

          {/* ─── Monthly Pace / Revenue Goal ─── */}
          {revenueGoal && revenueGoal.target > 0 && (
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitleInline, { color: textColor }]}>
                  Monthly pace
                </Text>
                <Text style={[styles.goalPct, { color: revenueGoal.percent >= 100 ? success : primary }]}>
                  {revenueGoal.percent}% of avg
                </Text>
              </View>
              <View style={[styles.goalTrack, { backgroundColor: isDark ? '#27272a' : '#e2e8f0' }]}>
                <View
                  style={[
                    styles.fill,
                    {
                      backgroundColor: revenueGoal.percent >= 100 ? success : primary,
                      width: `${Math.min(100, Math.max(revenueGoal.current > 0 ? 2 : 0, revenueGoal.percent))}%`,
                    },
                  ]}
                />
              </View>
              <View style={styles.goalFooterRow}>
                <Text style={[styles.goalMeta, { color: mutedColor }]}>
                  {formatCurrency(revenueGoal.current)} / {formatCurrency(revenueGoal.target)}
                </Text>
                <Text style={[styles.goalMeta, { color: mutedColor }]}>
                  Pace: {formatCurrency(revenueGoal.projectedMonthEnd)} (d{revenueGoal.elapsedDays}/{revenueGoal.daysInMonth})
                </Text>
              </View>
            </View>
          )}

          {/* ─── Schedule Utilization ─── */}
          {utilization && (
            <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitleInline, { color: textColor }]}>
                  Schedule utilization
                </Text>
                <Text style={[styles.utilCaption, { color: mutedColor }]}>
                  {utilization.activeTechs} {utilization.activeTechs === 1 ? 'tech' : 'techs'} · 8h/day
                </Text>
              </View>
              <View style={styles.utilRow}>
                <View style={styles.utilCol}>
                  <View style={styles.utilHeader}>
                    <Text style={[styles.utilLabel, { color: mutedColor }]}>Today</Text>
                    <Text style={[styles.utilPct, { color: textColor }]}>{utilization.todayPercent}%</Text>
                  </View>
                  <View style={[styles.track, { backgroundColor: isDark ? '#27272a' : '#f1f5f9' }]}>
                    <View
                      style={[
                        styles.fill,
                        {
                          backgroundColor: '#1F9D6B',
                          width: `${Math.min(100, Math.max(utilization.todayHours > 0 ? 3 : 0, utilization.todayPercent))}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.utilSub, { color: mutedColor }]}>
                    {utilization.todayHours}/{utilization.todayCapacityHours}h · {utilization.todayDone}/{utilization.todayAppointments} done
                  </Text>
                </View>

                <View style={[styles.utilDivider, { backgroundColor: dividerColor }]} />

                <View style={styles.utilCol}>
                  <View style={styles.utilHeader}>
                    <Text style={[styles.utilLabel, { color: mutedColor }]}>This week</Text>
                    <Text style={[styles.utilPct, { color: textColor }]}>{utilization.weekPercent}%</Text>
                  </View>
                  <View style={[styles.track, { backgroundColor: isDark ? '#27272a' : '#f1f5f9' }]}>
                    <View
                      style={[
                        styles.fill,
                        {
                          backgroundColor: '#3B6FD1',
                          width: `${Math.min(100, Math.max(utilization.weekHours > 0 ? 3 : 0, utilization.weekPercent))}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.utilSub, { color: mutedColor }]}>
                    {utilization.weekHours}/{utilization.weekCapacityHours}h · {utilization.weekAppointments} appts
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* ─── Period Switcher for period-scoped metrics ─── */}
          <View style={styles.periodHeaderRow}>
            <Text style={[styles.periodHeaderLabel, { color: mutedColor }]}>
              PERIOD METRICS
            </Text>
            {periodLoading && <ActivityIndicator size="small" color={primary} />}
          </View>
          <View style={[styles.periodSwitcher, { backgroundColor: isDark ? '#18181b' : '#e2e8f0', borderColor: cardBorder }]}>
            {DASHBOARD_PERIODS.map((p) => {
              const active = p.key === period;
              return (
                <Pressable
                  key={p.key}
                  onPress={() => handleSelectPeriod(p.key)}
                  style={[
                    styles.periodBtn,
                    active && { backgroundColor: isDark ? '#27272a' : '#ffffff' },
                  ]}
                >
                  <Text
                    style={[
                      styles.periodBtnText,
                      { color: active ? textColor : mutedColor, fontWeight: active ? '800' : '600' },
                    ]}
                  >
                    {p.short}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* ─── Admin Job & Retention KPIs (2×2) ─── */}
          {hasAdminJobStats && (
            <View style={styles.kpiGrid}>
              {jobsCountForPeriod !== undefined && (
                <MiniStatCard
                  label={`Jobs (${activePeriodShort})`}
                  value={String(jobsCountForPeriod)}
                  color="#3B6FD1"
                  icon={{ ios: 'chart.bar.fill', android: 'bar_chart', web: 'bar_chart' }}
                  isDark={isDark}
                />
              )}
              {data?.jobsForLastWeek !== undefined && (
                <MiniStatCard
                  label="Jobs (7d)"
                  value={String(data.jobsForLastWeek)}
                  color="#D99A1E"
                  icon={{ ios: 'chart.bar.fill', android: 'bar_chart', web: 'bar_chart' }}
                  isDark={isDark}
                />
              )}
              {data?.jobsAverageForDay !== undefined && (
                <MiniStatCard
                  label="Avg jobs / day"
                  value={String(data.jobsAverageForDay)}
                  color="#7B6AD6"
                  icon={{ ios: 'speedometer', android: 'speed', web: 'speed' }}
                  isDark={isDark}
                />
              )}
              {data?.repeatCustomerRate !== undefined && (
                <MiniStatCard
                  label="Repeat rate"
                  value={`${data.repeatCustomerRate}%`}
                  color="#1F9D6B"
                  icon={{ ios: 'arrow.2.circlepath', android: 'repeat', web: 'repeat' }}
                  isDark={isDark}
                />
              )}
            </View>
          )}

          {/* ─── Charts ─── */}
          <BarChartCard
            title="This week"
            subtitle="Tap a bar to see the exact amount"
            values={data?.daylyForCurrentWeek || []}
            labels={WEEK_DAYS}
            isDark={isDark}
          />

          <BarChartCard
            title="Last 7 weeks"
            values={data?.lastSevenWeeks || []}
            labels={SEVEN_WEEKS_LABELS}
            isDark={isDark}
            highlightLast
          />

          <BarChartCard
            title="Last 13 months"
            subtitle="Scroll horizontally to compare with last year"
            values={data?.lastTwelveMonths?.series || []}
            labels={data?.lastTwelveMonths?.labels || []}
            isDark={isDark}
            scrollable
            minBarSlotWidth={46}
            highlightLast
          />

          {/* ─── Payment Methods Split ─── */}
          <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: textColor }]}>
              Payment Methods ({activePeriodLabel})
            </Text>
            {paymentTotal > 0 ? (
              <View style={{ gap: 12 }}>
                {paymentSplit.map((item, idx) => {
                  const pct = Math.round(((item.amount || 0) / paymentTotal) * 100);
                  const barColor = CHART_COLORS[idx % CHART_COLORS.length];
                  return (
                    <View key={`${item.type}-${idx}`} style={{ gap: 5 }}>
                      <View style={styles.splitRow}>
                        <View style={styles.splitLabelWrap}>
                          <View style={[styles.dot, { backgroundColor: barColor }]} />
                          <Text style={[styles.splitLabel, { color: textColor }]} numberOfLines={1}>
                            {item.type}
                          </Text>
                        </View>
                        <View style={styles.splitRight}>
                          <Text style={[styles.splitPct, { color: mutedColor }]}>{pct}%</Text>
                          <Text style={[styles.splitAmount, { color: textColor }]}>
                            {formatCurrency(item.amount)}
                          </Text>
                        </View>
                      </View>
                      <View style={[styles.track, { backgroundColor: isDark ? '#27272a' : '#f1f5f9' }]}>
                        <View
                          style={[
                            styles.fill,
                            { backgroundColor: barColor, width: `${Math.max(pct, item.amount > 0 ? 2 : 0)}%` },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={[styles.emptyCardText, { color: mutedColor }]}>No payment data available</Text>
            )}
          </View>

          {/* ─── Technician Performance ─── */}
          <View style={[styles.sectionCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: textColor }]}>
              Technician Performance ({activePeriodLabel})
            </Text>
            {techPerf.length > 0 ? (
              <View>
                {techPerf.map((item, idx) => (
                  <View
                    key={item.techId}
                    style={[
                      styles.techRow,
                      idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: dividerColor },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.techName, { color: textColor }]} numberOfLines={1}>
                        {item.techName}
                      </Text>
                      <Text style={[styles.techMeta, { color: mutedColor }]}>
                        {item.jobsCount} {item.jobsCount === 1 ? 'job' : 'jobs'} · Avg {formatCurrency(item.avgTicket)}
                      </Text>
                    </View>
                    <Text style={[styles.techTotal, { color: success }]}>
                      {formatCurrency(item.totalCollected)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={[styles.emptyCardText, { color: mutedColor }]}>
                No technician performance data available
              </Text>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function KpiCard({
  label,
  value,
  rawValue,
  previous,
  compareLabel,
  footnote,
  isDark,
}: {
  label: string;
  value: string;
  rawValue: number;
  previous?: number;
  compareLabel?: string;
  footnote?: string;
  isDark: boolean;
}) {
  const cardBg = isDark ? '#18181b' : '#ffffff';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const textColor = isDark ? '#f8fafc' : '#0f172a';
  const mutedColor = isDark ? '#94a3b8' : '#64748b';
  const dividerColor = isDark ? '#27272a' : '#f1f5f9';

  const delta = computePeriodDelta(rawValue, previous);
  const deltaColors =
    delta?.direction === 'up'
      ? { bg: isDark ? 'rgba(52,211,153,0.16)' : 'rgba(22,163,74,0.1)', text: isDark ? '#34d399' : '#16a34a' }
      : delta?.direction === 'down'
        ? { bg: isDark ? 'rgba(248,113,113,0.16)' : 'rgba(220,38,38,0.1)', text: isDark ? '#f87171' : '#dc2626' }
        : { bg: isDark ? '#27272a' : '#f1f5f9', text: mutedColor };

  return (
    <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      <View style={styles.kpiHeaderRow}>
        <Text style={[styles.kpiLabel, { color: mutedColor }]} numberOfLines={1}>
          {label}
        </Text>
        {delta && (
          <View style={[styles.deltaBadge, { backgroundColor: deltaColors.bg }]}>
            <Text style={[styles.deltaBadgeText, { color: deltaColors.text }]}>{delta.label}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.kpiValue, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {typeof previous === 'number' && compareLabel ? (
        <Text style={[styles.kpiCompare, { color: mutedColor }]} numberOfLines={1}>
          {compareLabel}: {formatCurrency(previous)}
        </Text>
      ) : null}
      {footnote ? (
        <Text style={[styles.kpiFoot, { color: mutedColor, borderTopColor: dividerColor }]} numberOfLines={2}>
          {footnote}
        </Text>
      ) : null}
    </View>
  );
}

function MiniStatCard({
  label,
  value,
  color,
  icon,
  isDark,
}: {
  label: string;
  value: string;
  color: string;
  icon: any;
  isDark: boolean;
}) {
  const cardBg = isDark ? '#18181b' : '#ffffff';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const textColor = isDark ? '#f8fafc' : '#0f172a';
  const mutedColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <View style={[styles.miniCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.kpiLabel, { color: mutedColor }]}>{label}</Text>
        <Text style={[styles.miniValue, { color: textColor }]}>{value}</Text>
      </View>
      <View style={[styles.miniIcon, { backgroundColor: `${color}1F` }]}>
        <SymbolView name={icon} size={17} tintColor={color} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: '800',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginTop: 6,
  },
  errorSubtitle: {
    fontSize: 13,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 10,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 28,
  },
  customersCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  customersIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customersLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  customersCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
    flexWrap: 'wrap',
  },
  customersCount: {
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  newBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  newBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  quickActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  quickActionText: {
    fontSize: 13,
    fontWeight: '700',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  kpiCard: {
    width: '48.4%',
    flexGrow: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    justifyContent: 'space-between',
  },
  kpiHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  deltaBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  deltaBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '800',
    marginTop: 4,
    fontVariant: ['tabular-nums'],
  },
  kpiCompare: {
    fontSize: 10.5,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  kpiFoot: {
    fontSize: 10.5,
    marginTop: 8,
    paddingTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    fontVariant: ['tabular-nums'],
  },
  miniCard: {
    width: '48.4%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  miniValue: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  miniIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  sectionTitleInline: {
    fontSize: 15,
    fontWeight: '700',
  },
  alertCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  alertCountText: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
  },
  alertDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  alertRowText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  alertRowCount: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  alertItemsWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginLeft: 16,
    paddingVertical: 4,
  },
  alertItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 8,
  },
  alertItemName: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  alertItemMeta: {
    fontSize: 11.5,
    marginTop: 1,
  },
  goalPct: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  goalTrack: {
    height: 9,
    borderRadius: 5,
    overflow: 'hidden',
  },
  goalFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  goalMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  utilCaption: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  utilRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  utilCol: {
    flex: 1,
    gap: 6,
  },
  utilDivider: {
    width: StyleSheet.hairlineWidth,
  },
  utilHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  utilLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  utilPct: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  utilSub: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  periodHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingHorizontal: 2,
  },
  periodHeaderLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  periodSwitcher: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    marginBottom: 12,
    gap: 3,
  },
  periodBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodBtnText: {
    fontSize: 12.5,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  splitLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  splitLabel: {
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  splitRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  splitPct: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  splitAmount: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 62,
    textAlign: 'right',
  },
  track: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
  techRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    gap: 10,
  },
  techName: {
    fontSize: 15,
    fontWeight: '700',
  },
  techMeta: {
    fontSize: 12,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  techTotal: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  emptyCardText: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 18,
  },
});
