// 登録の削除で「削除待ち」になった写真を、Storage API で消す。
// 外からは何も受け取らない。合い言葉が合わなければ何もしない。
import { createClient } from 'npm:@supabase/supabase-js@2'

// Supabase が Edge Function に自動で渡す、管理用の鍵（ここには書かない）
const adminKey = (): string =>
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
  JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default

Deno.serve(async (req) => {
  const token = req.headers.get('x-cleanup-token')
  if (req.method !== 'POST' || !token) return new Response('not allowed', { status: 403 })

  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    adminKey(),
    { auth: { persistSession: false } },
  )

  const { data: paths, error } = await db.rpc('photo_cleanup_claim', { p_token: token })
  if (error) return new Response('not allowed', { status: error.code === '42501' ? 403 : 500 })
  if (!paths?.length) return Response.json({ removed: 0 })

  const { data: removed, error: rmError } = await db.storage.from('pet-meds').remove(paths)
  if (rmError) {
    console.error('remove failed', rmError.message)
    return new Response('retry later', { status: 500 })
  }
  // もう一度呼ぶと、消えた分が「削除待ち」から外れる
  await db.rpc('photo_cleanup_claim', { p_token: token })
  return Response.json({ removed: removed?.length ?? 0 })
})
