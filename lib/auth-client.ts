'use client';

import { betterAuthClient, useAuthBridge } from '../components/AuthBridgeProvider';

export const authClient = betterAuthClient;
export const { signIn, signOut } = betterAuthClient;

export function isClerkEnabled(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
}

export function useSession() {
  const bridge = useAuthBridge();
  return {
    data: bridge.data,
    isPending: bridge.isPending,
    authProvider: bridge.authProvider,
  };
}

export function useSignOut() {
  return useAuthBridge().signOut;
}
