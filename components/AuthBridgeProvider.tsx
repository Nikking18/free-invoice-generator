'use client';

import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { useClerk, useUser } from '@clerk/nextjs';
import { createAuthClient } from 'better-auth/react';
import { magicLinkClient, organizationClient } from 'better-auth/client/plugins';

export const betterAuthClient = createAuthClient({
  plugins: [magicLinkClient(), organizationClient()],
});

export interface AppSessionUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
}

export interface AppSessionState {
  data: { user: AppSessionUser } | null;
  isPending: boolean;
  authProvider: 'clerk' | 'better-auth';
  signOut: () => Promise<void>;
}

const AuthBridgeContext = createContext<AppSessionState | null>(null);

function ClerkAuthBridge({ children }: { children: React.ReactNode }) {
  const { user, isLoaded } = useUser();
  const clerk = useClerk();

  const handleSignOut = useCallback(async () => {
    await clerk.signOut({ redirectUrl: '/' });
  }, [clerk]);

  const value = useMemo<AppSessionState>(() => {
    if (!isLoaded) {
      return {
        data: null,
        isPending: true,
        authProvider: 'clerk',
        signOut: handleSignOut,
      };
    }

    if (!user) {
      return {
        data: null,
        isPending: false,
        authProvider: 'clerk',
        signOut: handleSignOut,
      };
    }

    const email =
      user.primaryEmailAddress?.emailAddress ||
      user.emailAddresses[0]?.emailAddress ||
      '';
    const fullName =
      user.fullName?.trim() ||
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      email.split('@')[0] ||
      'User';

    return {
      data: {
        user: {
          id: user.id,
          email,
          name: fullName,
          image: user.imageUrl || null,
        },
      },
      isPending: false,
      authProvider: 'clerk',
      signOut: handleSignOut,
    };
  }, [handleSignOut, isLoaded, user]);

  return (
    <AuthBridgeContext.Provider value={value}>{children}</AuthBridgeContext.Provider>
  );
}

function BetterAuthBridge({ children }: { children: React.ReactNode }) {
  const { data, isPending } = betterAuthClient.useSession();

  const handleSignOut = useCallback(async () => {
    await betterAuthClient.signOut();
  }, []);

  const value = useMemo<AppSessionState>(() => {
    if (!data?.user) {
      return {
        data: null,
        isPending,
        authProvider: 'better-auth',
        signOut: handleSignOut,
      };
    }
    return {
      data: {
        user: {
          id: data.user.id,
          email: data.user.email,
          name: data.user.name,
          image: data.user.image ?? null,
        },
      },
      isPending,
      authProvider: 'better-auth',
      signOut: handleSignOut,
    };
  }, [data, handleSignOut, isPending]);

  return (
    <AuthBridgeContext.Provider value={value}>{children}</AuthBridgeContext.Provider>
  );
}

export function AuthBridgeProvider({
  useClerkAuth,
  children,
}: {
  useClerkAuth: boolean;
  children: React.ReactNode;
}) {
  if (useClerkAuth) {
    return <ClerkAuthBridge>{children}</ClerkAuthBridge>;
  }
  return <BetterAuthBridge>{children}</BetterAuthBridge>;
}

export function useAuthBridge(): AppSessionState {
  const ctx = useContext(AuthBridgeContext);
  if (!ctx) {
    return {
      data: null,
      isPending: false,
      authProvider: 'better-auth',
      signOut: async () => {
        await betterAuthClient.signOut();
      },
    };
  }
  return ctx;
}
