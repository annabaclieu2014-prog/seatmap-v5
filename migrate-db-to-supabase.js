require('dotenv').config();

const fs = require('fs');
const path = require('path');
const supabase = require('./supabase');

const DB_FILE = path.join(__dirname, 'data', 'db.json');

function cleanClass(c) {
  return {
    id: String(c.id),
    class_name: String(c.className || ''),
    school_year: String(c.schoolYear || ''),
    created_at: c.createdAt || new Date().toISOString(),
    seats: c.seats || {},
    roles: Array.isArray(c.roles) ? c.roles : [],
    seat_version: Number.isInteger(c.seatVersion) ? c.seatVersion : 0,
    current_week: Math.min(4, Math.max(1, Number(c.currentWeek) || 1))
  };
}

async function main() {
  if (!fs.existsSync(DB_FILE)) {
    console.log('Không có data/db.json. Không cần migrate.');
    return;
  }

  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const classes = Array.isArray(db.classes) ? db.classes : [];

  for (const raw of classes) {
    const c = cleanClass(raw);

    // Prefer an existing row with the same class + school year.
    const { data: matches, error: findError } = await supabase
      .from('classes')
      .select('id')
      .eq('class_name', c.class_name)
      .eq('school_year', c.school_year)
      .limit(1);

    if (findError) throw findError;

    const targetId = matches && matches.length ? matches[0].id : c.id;

    const { error } = await supabase.from('classes').upsert({
      ...c,
      id: targetId
    }, { onConflict: 'id' });

    if (error) throw error;

    console.log(`Đã migrate: ${c.class_name} — ${c.school_year} → id ${targetId}`);
  }

  console.log('MIGRATE SUPABASE HOÀN TẤT');
}

main().catch(err => {
  console.error('MIGRATE THẤT BẠI');
  console.error(err);
  process.exit(1);
});
