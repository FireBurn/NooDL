import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, platform, tokenStore } from './api';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.me();
      } catch (error) {
        // Signed out is an expected state, not an error.
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 30_000,
  });
}

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email: string; password: string }) => {
      const result = await api.login({
        ...input,
        deviceLabel:
          platform === 'web'
            ? 'Web browser'
            : `NooDL for ${platform === 'ios' ? 'iPhone' : 'Android'}`,
      });
      if (result.token) await tokenStore.set(result.token);
      return result;
    },
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (everywhere: boolean = false) => {
      try {
        await (everywhere ? api.logoutEverywhere() : api.logout());
      } finally {
        await tokenStore.clear();
      }
    },
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(['me'], null);
    },
  });
}
