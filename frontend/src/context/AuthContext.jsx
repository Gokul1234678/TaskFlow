
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
} from 'react';

import api, {
  registerAuthHandlers,
  setApiAccessToken,
} from '../services/api.js';

export const AuthContext = createContext(null);

// Share the session restoration request between initialization attempts.
let sessionRestorePromise = null;

const initialState = {
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isInitializing: true,
  systemHealth: null,
  notifications: [],
  unreadCount: 0,
  notificationsLoading: false,
};

function authReducer(state, action) {
  switch (action.type) {
    case 'SET_HEALTH':
      return { ...state, systemHealth: action.payload };

    case 'SET_SESSION':
      return {
        ...state,
        user: action.payload.user,
        accessToken: action.payload.accessToken,
        isAuthenticated: Boolean(
          action.payload.accessToken && action.payload.user
        ),
        isInitializing: false,
      };

    case 'UPDATE_USER':
      return { ...state, user: action.payload };

    case 'CLEAR_SESSION':
      return {
        ...state,
        user: null,
        accessToken: null,
        isAuthenticated: false,
        isInitializing: false,
        notifications: [],
        unreadCount: 0,
      };

    case 'INIT_DONE':
      return { ...state, isInitializing: false };

    case 'NOTIFICATIONS_LOADING':
      return { ...state, notificationsLoading: action.payload };

    case 'SET_NOTIFICATIONS':
      return {
        ...state,
        notifications: action.payload.notifications,
        unreadCount: action.payload.unreadCount,
        notificationsLoading: false,
      };

    case 'UPDATE_UNREAD_COUNT':
      return { ...state, unreadCount: action.payload };

    default:
      return state;
  }
}

export function AuthProvider({ children }) {
  const [state, dispatch] = useReducer(authReducer, initialState);

  const setSession = useCallback(({ accessToken, user }) => {
    setApiAccessToken(accessToken);

    dispatch({
      type: 'SET_SESSION',
      payload: { accessToken, user },
    });
  }, []);

  const clearSession = useCallback(() => {
    setApiAccessToken(null);
    dispatch({ type: 'CLEAR_SESSION' });
  }, []);

  const updateUser = useCallback((user) => {
    dispatch({ type: 'UPDATE_USER', payload: user });
  }, []);

  const fetchNotifications = useCallback(async () => {
    dispatch({
      type: 'NOTIFICATIONS_LOADING',
      payload: true,
    });

    try {
      const res = await api.get('/api/notifications');

      dispatch({
        type: 'SET_NOTIFICATIONS',
        payload: {
          notifications: res.data?.data || [],
          unreadCount: res.data?.unreadCount ?? 0,
        },
      });
    } catch {
      dispatch({
        type: 'NOTIFICATIONS_LOADING',
        payload: false,
      });
    }
  }, []);

  const markNotificationRead = useCallback(
    async (notificationId) => {
      const res = await api.patch(
        `/api/notifications/${notificationId}/read`
      );

      const updated = state.notifications.map((item) =>
        item.id === notificationId
          ? { ...item, isRead: true }
          : item
      );

      dispatch({
        type: 'SET_NOTIFICATIONS',
        payload: {
          notifications: updated,
          unreadCount:
            res.data?.unreadCount ??
            Math.max(0, state.unreadCount - 1),
        },
      });
    },
    [state.notifications, state.unreadCount]
  );

  const markAllNotificationsRead = useCallback(async () => {
    await api.patch('/api/notifications/read-all');

    dispatch({
      type: 'SET_NOTIFICATIONS',
      payload: {
        notifications: state.notifications.map((n) => ({
          ...n,
          isRead: true,
        })),
        unreadCount: 0,
      },
    });
  }, [state.notifications]);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // Clear local session regardless of server response.
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const logoutAllDevices = useCallback(async () => {
    try {
      await api.post('/api/auth/logout-all');
    } finally {
      clearSession();
    }
  }, [clearSession]);

  // Register Axios authentication callbacks.
  useEffect(() => {
    registerAuthHandlers({
      onRefreshed: (payload) => {
        setApiAccessToken(payload.accessToken);
        dispatch({
          type: 'SET_SESSION',
          payload,
        });
      },

      onFailure: () => {
        clearSession();
      },
    });
  }, [clearSession]);

  // Check backend health and restore the session.
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      let dbReady = false;

      try {
        const healthRes = await api.get('/api/health');
        const health = healthRes.data?.data || null;

        if (!active) return;

        dispatch({
          type: 'SET_HEALTH',
          payload: health,
        });

        dbReady = Boolean(health?.databaseConnected);
      } catch {
        dbReady = false;
      }

      // Do not continue if this effect has been cleaned up.
      if (!active) return;

      if (!dbReady) {
        dispatch({ type: 'INIT_DONE' });
        return;
      }

      try {
        // Reuse an existing initialization refresh request.
        if (!sessionRestorePromise) {
          sessionRestorePromise = api
            .post('/api/auth/refresh', {})
            .finally(() => {
              sessionRestorePromise = null;
            });
        }

        const res = await sessionRestorePromise;
        const payload = res.data?.data;

        if (!active) return;

        if (payload?.accessToken && payload?.user) {
          setSession(payload);
        } else {
          setApiAccessToken(null);
          dispatch({ type: 'INIT_DONE' });
        }
      } catch {
        if (!active) return;

        setApiAccessToken(null);
        dispatch({ type: 'INIT_DONE' });
      }
    }

    bootstrap();

    return () => {
      active = false;
    };
  }, [setSession]);

  // Fetch notifications after successful authentication.
  useEffect(() => {
    if (state.isAuthenticated) {
      fetchNotifications();
    }
  }, [state.isAuthenticated, fetchNotifications]);

  const value = useMemo(
    () => ({
      ...state,
      setSession,
      clearSession,
      updateUser,
      logout,
      logoutAllDevices,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
    }),
    [
      state,
      setSession,
      clearSession,
      updateUser,
      logout,
      logoutAllDevices,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
