import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import * as storage from '../utils/storage';
import { API_URL } from '../constants/Config';
import { forgetPushToken, unregisterPushToken } from '../utils/pushNotifications';
import { forgetVoipCalls, stopVoipCalls } from '../utils/voipCalls';
import { stopLocationTracking } from '../utils/locationTracking';
import type { LocationSharingConfig } from '../utils/locationSharing';

/** A request to our API that needs the session — i.e. anything but signing in. */
function isSessionRequest(input: RequestInfo | URL): boolean {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return !!API_URL && url.startsWith(API_URL) && !url.startsWith(`${API_URL}/auth/`);
}

export interface User {
  id?: number;
  name: string;
  email: string;
  phone?: string;
  company_id?: number;
  color?: string;
  roles_ids?: number[];
  /** Per-user settings from initial-data, all values are strings ('true' / 'false' / '3') */
  settings?: Record<string, string>;
}

export interface CompanySettings {
  timerEnabled?: string;
  zelleQrCode?: string;
  venmoQrCode?: string;
  [key: string]: any;
}

export interface CompanyService {
  id: number;
  title: string;
  description: string;
  price: string;
}

export type EmployeePresence = 'online' | 'away' | 'on-call' | 'offline';

export interface CompanyEmployee {
  id: number;
  name: string;
  color: string;
  /** For calling a colleague from the dialer */
  phone?: string | null;
  active?: number;
  roles_ids?: number[];
  /** Live presence from initial-data + team_presence_update socket event */
  status?: EmployeePresence | string;
}

export interface CompanyTag {
  id: number;
  title: string;
  color: string;
}

export interface CompanyPhone {
  id: number;
  phone: string;
  description?: string;
  color?: string;
  is_primary?: boolean;
  /** Telephony provider handling the line; null = calls aren't routed through us (no call flows) */
  provider?: string | null;
  /** Calls on this line are recorded automatically — the Record button starts lit */
  auto_record_calls?: boolean;
  /** Link to the company's 10DLC campaign; texts go out only from an ASSIGNED number */
  sms_status?: 'NOT_ASSIGNED' | 'PENDING' | 'ASSIGNED' | 'FAILED';
  /** Whether I'm assigned to this line: see its conversations and stats, call and text from it */
  can_access?: boolean;
}

interface AuthContextType {
  token: string | null;
  user: User | null;
  isLoading: boolean;
  companySettings: CompanySettings | null;
  companyServices: CompanyService[];
  companyTags: CompanyTag[];
  companyEmployees: CompanyEmployee[];
  companyPhones: CompanyPhone[];
  /** Company passed 10DLC registration — without it no number may send SMS */
  smsDlcApproved: boolean;
  /** Admin or dispatcher — everything a technician-only account can't see (Calls tab, …) */
  isStaff: boolean;
  /** Company-wide unread calls + texts; seeded by initial-data, kept fresh by the socket */
  callsUnread: number;
  setCallsUnread: (n: number) => void;
  /** My unread comment mentions/replies (Mentions on the Calls tab); initial-data + socket */
  mentionsUnread: number;
  setMentionsUnread: (n: number) => void;
  /** Who can be @mentioned in call/SMS comments — decided by the backend (staff with access to calls) */
  mentionableUserIds: number[];
  login: (token: string, user: User) => Promise<void>;
  logout: () => Promise<void>;
  fetchInitialData: (token: string) => Promise<void>;
  /** Saves one user setting (POST /profile/update-settings); resolves false if the server refused */
  updateUserSetting: (key: string, value: string) => Promise<boolean>;
  /** Saves location sharing settings (PUT /location/settings) and syncs local user state */
  updateLocationSharingSettings: (patch: Partial<LocationSharingConfig>) => Promise<LocationSharingConfig | null>;
  /** Applies a live team_presence_update event to companyEmployees */
  updateEmployeeStatus: (userId: number, status: string) => void;
  /** Batch-updates companyEmployees statuses from presence:sync */
  setEmployeeStatuses: (statuses: Record<number | string, string>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [companyServices, setCompanyServices] = useState<CompanyService[]>([]);
  const [companyTags, setCompanyTags] = useState<CompanyTag[]>([]);
  const [companyEmployees, setCompanyEmployees] = useState<CompanyEmployee[]>([]);
  const [companyPhones, setCompanyPhones] = useState<CompanyPhone[]>([]);
  const [smsDlcApproved, setSmsDlcApproved] = useState(false);
  const [callsUnread, setCallsUnread] = useState(0);
  const [mentionsUnread, setMentionsUnread] = useState(0);
  const [mentionableUserIds, setMentionableUserIds] = useState<number[]>([]);

  const fetchInitialData = async (activeToken: string) => {
    try {
      const response = await fetch(`${API_URL}/initial-data`, {
        headers: {
          'Authorization': `Bearer ${activeToken}`,
          'Accept': 'application/json',
        },
      });
      if (response.status === 200 || response.status === 201) {
        const data = await response.json();
        if (data.user) {
          setUser(data.user);
          await storage.setItem('auth_user', JSON.stringify(data.user));
        }
        if (data.companySettings) {
          setCompanySettings(data.companySettings);
          await storage.setItem('company_settings', JSON.stringify(data.companySettings));
        }
        if (Array.isArray(data.companyTags)) {
          const tags: CompanyTag[] = data.companyTags.map((t: any) => ({ id: t.id, title: t.title, color: t.color }));
          setCompanyTags(tags);
          await storage.setItem('company_tags', JSON.stringify(tags));
        }
        if (data.companyServices) {
          setCompanyServices(data.companyServices);
          await storage.setItem('company_services', JSON.stringify(data.companyServices));
        }
        if (data.companyEmployees) {
          // Keep only the fields the app needs — the full payload carries presence/roles we don't use
          const employees: CompanyEmployee[] = data.companyEmployees.map((e: any) => ({
            id: e.id,
            name: e.name,
            color: e.color,
            phone: e.phone ?? null,
            active: e.active,
            roles_ids: e.roles_ids,
            status: e.status ?? 'offline',
          }));
          setCompanyEmployees(employees);
          await storage.setItem('company_employees', JSON.stringify(employees));
        }
        if (typeof data.callsUnread === 'number') setCallsUnread(data.callsUnread);
        if (typeof data.mentionsUnread === 'number') setMentionsUnread(data.mentionsUnread);
        if (Array.isArray(data.mentionableUserIds)) setMentionableUserIds(data.mentionableUserIds.map(Number));
        if (Array.isArray(data.companyPhoneNumbers)) {
          const phones: CompanyPhone[] = data.companyPhoneNumbers.map((p: any) => ({
            id: p.id,
            phone: p.phone,
            description: p.description,
            color: p.color,
            is_primary: p.is_primary,
            provider: p.provider ?? null,
            auto_record_calls: !!p.auto_record_calls,
            sms_status: p.sms_status ?? 'NOT_ASSIGNED',
            // Without this the dialer and the number filter drop every line: they show only lines I'm assigned to
            can_access: !!p.can_access,
          }));
          setCompanyPhones(phones);
          await storage.setItem('company_phones', JSON.stringify(phones));
        }
        if (data.companyDlc) {
          const approved = !!data.companyDlc.isApproved;
          setSmsDlcApproved(approved);
          await storage.setItem('company_dlc_approved', approved ? 'true' : 'false');
        }
      }
    } catch (e) {
      console.error('Failed to fetch initial data', e);
    }
  };

  useEffect(() => {
    async function loadStoredData() {
      try {
        const storedToken = await storage.getItem('auth_token');
        const storedUser = await storage.getItem('auth_user');
        const storedSettings = await storage.getItem('company_settings');
        const storedServices = await storage.getItem('company_services');
        const storedEmployees = await storage.getItem('company_employees');
        const storedPhones = await storage.getItem('company_phones');
        const storedTags = await storage.getItem('company_tags');
        if (storedTags) {
          try {
            setCompanyTags(JSON.parse(storedTags));
          } catch {}
        }
        const storedDlcApproved = await storage.getItem('company_dlc_approved');
        setSmsDlcApproved(storedDlcApproved === 'true');
        
        if (storedToken) {
          setToken(storedToken);
          // Fetch fresh settings from api in background
          fetchInitialData(storedToken);
        }
        if (storedUser) {
          try {
            setUser(JSON.parse(storedUser));
          } catch (e) {
            console.error('Failed to parse stored user JSON', e);
          }
        }
        if (storedSettings) {
          try {
            setCompanySettings(JSON.parse(storedSettings));
          } catch (e) {
            console.error('Failed to parse stored company settings JSON', e);
          }
        }
        if (storedServices) {
          try {
            setCompanyServices(JSON.parse(storedServices));
          } catch (e) {
            console.error('Failed to parse stored company services JSON', e);
          }
        }
        if (storedEmployees) {
          try {
            setCompanyEmployees(JSON.parse(storedEmployees));
          } catch (e) {
            console.error('Failed to parse stored company employees JSON', e);
          }
        }
        if (storedPhones) {
          try {
            setCompanyPhones(JSON.parse(storedPhones));
          } catch (e) {
            console.error('Failed to parse stored company phones JSON', e);
          }
        }
      } catch (e) {
        console.error('Failed to load auth data from storage', e);
      } finally {
        setIsLoading(false);
      }
    }
    loadStoredData();
  }, []);

  const login = async (newToken: string, newUser: User) => {
    try {
      await storage.setItem('auth_token', newToken);
      await storage.setItem('auth_user', JSON.stringify(newUser));
      setToken(newToken);
      setUser(newUser);
      // Fetch settings immediately on login
      await fetchInitialData(newToken);
    } catch (e) {
      console.error('Failed to save auth data on login', e);
    }
  };

  const logout = async () => {
    // While the session is still valid: stop this phone getting the user's pushes
    if (token) await unregisterPushToken(token);
    // …and the calls: otherwise the next person on this phone gets this user's calls
    if (token) await stopVoipCalls(token);
    // …and live location sharing: remove marker immediately and stop background GPS
    await stopLocationTracking(token);

    await clearSession();
  };

  /** Forgets the session on this device; the root layout then redirects to /login. */
  const clearSession = async () => {
    try {
      await storage.removeItem('auth_token');
      await storage.removeItem('auth_user');
      await storage.removeItem('company_settings');
      await storage.removeItem('company_services');
      await storage.removeItem('company_employees');
      await storage.removeItem('company_phones');
      await storage.removeItem('company_tags');
      await storage.removeItem('company_dlc_approved');
      setToken(null);
      setUser(null);
      setCompanySettings(null);
      setCompanyServices([]);
      setCompanyEmployees([]);
      setCompanyPhones([]);
      setCompanyTags([]);
      setSmsDlcApproved(false);
      setCallsUnread(0);
      setMentionsUnread(0);
      setMentionableUserIds([]);
    } catch (e) {
      console.error('Failed to remove auth data on logout', e);
    }
  };

  /*
   * Any 401 from our API means the stored session is dead, so sign out instead of
   * letting each screen show "Unauthorized". The usual way to get here: SecureStore
   * lives in the iOS Keychain, which survives deleting the app, so a reinstall
   * starts with the previous install's token, long since revoked on the server.
   *
   * One interceptor around fetch rather than a check in every call site — the
   * screens call fetch directly in dozens of places. Sign-in itself is excluded:
   * there a 401 is just a wrong password.
   */
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const clearSessionRef = useRef(clearSession);
  clearSessionRef.current = clearSession;

  useEffect(() => {
    const originalFetch = globalThis.fetch;
    let expiring = false;

    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await originalFetch(input, init);

      if (response.status === 401 && tokenRef.current && !expiring && isSessionRequest(input)) {
        expiring = true;
        console.warn('[auth] Session rejected by the server (401), signing out');
        // The push token can't be removed with a dead session; the next sign-in
        // on this phone re-binds it on the server.
        Promise.all([forgetPushToken(), forgetVoipCalls(), stopLocationTracking(null)])
          .then(() => clearSessionRef.current())
          .finally(() => {
            expiring = false;
          });
      }

      return response;
    };

    return () => {
      globalThis.fetch = originalFetch;
    };
  }, []);

  // Optimistic: the switch flips at once and flips back if the server says no
  const applyUserSetting = (key: string, value: string | undefined) => {
    setUser((prev) => {
      if (!prev) return prev;
      const settings = { ...prev.settings };
      if (value === undefined) delete settings[key];
      else settings[key] = value;
      const next = { ...prev, settings };
      storage.setItem('auth_user', JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const updateUserSetting = async (key: string, value: string): Promise<boolean> => {
    if (!token) return false;
    const previous = user?.settings?.[key];
    applyUserSetting(key, value);

    try {
      const response = await fetch(`${API_URL}/profile/update-settings`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key, value }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return true;
    } catch (e) {
      console.error(`Failed to update user setting "${key}"`, e);
      applyUserSetting(key, previous);
      return false;
    }
  };

  const updateLocationSharingSettings = async (
    patch: Partial<LocationSharingConfig>,
  ): Promise<LocationSharingConfig | null> => {
    if (!token) return null;
    try {
      const response = await fetch(`${API_URL}/location/settings`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(patch),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const saved: LocationSharingConfig | undefined = data?.settings;
      if (saved) {
        applyUserSetting('locationSharing', JSON.stringify(saved));
        return saved;
      }
      return null;
    } catch (e) {
      console.error('Failed to update location sharing settings', e);
      return null;
    }
  };

  const updateEmployeeStatus = (userId: number, status: string) => {
    setCompanyEmployees((prev) => {
      let changed = false;
      const next = prev.map((e) => {
        if (Number(e.id) !== Number(userId) || e.status === status) return e;
        changed = true;
        return { ...e, status };
      });
      return changed ? next : prev;
    });
  };

  const setEmployeeStatuses = (statuses: Record<number | string, string>) => {
    setCompanyEmployees((prev) => {
      let changed = false;
      const next = prev.map((e) => {
        const status = statuses[e.id] ?? statuses[String(e.id)];
        if (status === undefined || e.status === status) return e;
        changed = true;
        return { ...e, status };
      });
      return changed ? next : prev;
    });
  };

  // Role ids: 1 admin, 2 technician, 3 dispatcher (nestjs/src/auth/enums/role.enum.ts)
  const isStaff = !!user?.roles_ids?.some((r) => r === 1 || r === 3);

  return (
    <AuthContext.Provider
      value={{ token, user, isLoading, companySettings, companyServices, companyTags, companyEmployees, companyPhones, smsDlcApproved, isStaff, callsUnread, setCallsUnread, mentionsUnread, setMentionsUnread, mentionableUserIds, login, logout, fetchInitialData, updateUserSetting, updateLocationSharingSettings, updateEmployeeStatus, setEmployeeStatuses }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
