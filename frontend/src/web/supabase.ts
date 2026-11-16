import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

// Use the browser-safe publishable key. RLS applies the signed-in user's permissions.
export const supabase = url && key?.startsWith('sb_publishable_') ? createClient(url, key) : null;
