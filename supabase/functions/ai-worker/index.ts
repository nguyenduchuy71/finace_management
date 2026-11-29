// supabase/functions/ai-worker/index.ts
//
// Edge cho AI nightly classifier: runner GitHub (repo private) KÉO tin đã che (claim) và GỬI verdict (report).
// Deploy: supabase functions deploy ai-worker --no-verify-jwt   (xác thực bằng header x-ai-worker-secret)
// Secret: supabase secrets set AI_WORKER_SECRET=<chuỗi ngẫu nhiên dài> (+ AI_* tuỳ chọn, xem .env.example)

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { loadAiConfig } from './ai-config.ts'
import { resolveAiRefs } from './ai-refs.ts'
import { handleAiWorker } from './ai-worker-handler.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

serve((req) => handleAiWorker(req, {
  db,
  cfg: loadAiConfig((k) => Deno.env.get(k)),
  now: () => new Date(),
  resolveRefs: resolveAiRefs,
}))
