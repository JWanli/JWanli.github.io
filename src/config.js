export function validatePublicConfig(env = {}) {
  const url = env.VITE_SUPABASE_URL?.trim()
  const key = env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!url || !key) throw new Error('缺少 VITE_SUPABASE_URL 或 VITE_SUPABASE_ANON_KEY')
  let parsed
  try { parsed = new URL(url) } catch { throw new Error('VITE_SUPABASE_URL 必须是有效网址') }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('数据服务地址必须使用 HTTP(S)')
  let publicKey = key.startsWith('sb_publishable_')
  if (key.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      publicKey = payload.role === 'anon'
    } catch { publicKey = false }
  }
  if (!publicKey) throw new Error('前端只能配置 publishable 或 anon key，不能使用服务端密钥')
  return { url, key }
}
