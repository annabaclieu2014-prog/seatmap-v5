require('dotenv').config();

const { createClient } = require('@supabase/supabase-js');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url) throw new Error('Thiếu SUPABASE_URL trong .env');
if (!key) throw new Error('Thiếu SUPABASE_SERVICE_ROLE_KEY trong .env');

module.exports = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false }
});
