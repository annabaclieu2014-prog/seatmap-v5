# SeatMap V5 — Supabase / 10A3 / 2026–2027

Bản V5 chuyển database từ `data/db.json` sang Supabase PostgreSQL, giữ giao diện và API của V4.

## Có sẵn

- 48 ghế: T1..T4 × B1..B6 × T/P.
- Học sinh chọn chỗ ở Tuần 1.
- Một thiết bị chỉ chọn được 1 chỗ trong lớp; tên học sinh cũng không được trùng.
- Giáo viên mới có quyền reset, tạo/xóa/sửa lớp, tạo chức vụ, gán chức vụ.
- Chức vụ hiển thị dưới tên học sinh.
- Chuyển Tuần 1–4 bằng cách di chuyển nguyên khối tổ theo chiều ngang.
- Realtime Socket.IO.
- Link học sinh + sao chép + QR.
- Xuất CSV.
- Database chính: Supabase.
- Có optimistic concurrency khi học sinh chọn ghế để tránh hai thiết bị ghi đè nhau.

## 1. Cài đặt

```powershell
npm.cmd install
```

## 2. Tạo `.env`

Tạo `.env` cùng thư mục với `server.js`:

```env
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
TEACHER_PASSWORD=123456
PUBLIC_BASE_URL=
PORT=3000
```

`SUPABASE_URL` chỉ là Project URL, KHÔNG thêm `/rest/v1/`.

Không đưa `.env` hoặc Service Role Key lên GitHub.

## 3. Chạy

```powershell
npm.cmd start
```

Mở:

`http://localhost:3000`

## 4. Nếu muốn đưa dữ liệu db.json cũ lên Supabase

Giữ `data/db.json` trong project rồi chạy:

```powershell
node migrate-db-to-supabase.js
```

Script ưu tiên ghép theo `class_name + school_year`, nên lớp 10A3 / 2026–2027 đã có trên Supabase sẽ được cập nhật thay vì tạo bản sao.

## 5. Supabase

Bảng cần có:

- `id` text primary key
- `class_name` text
- `school_year` text
- `created_at` timestamptz
- `seats` jsonb
- `roles` jsonb
- `seat_version` integer
- `current_week` integer

V5 dùng Service Role Key ở server; không đưa key này ra frontend.

## 6. Render

`render.yaml` đã khai báo:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `TEACHER_PASSWORD`
- `PUBLIC_BASE_URL`

Sau khi Render cấp URL HTTPS, đặt `PUBLIC_BASE_URL` bằng URL đó rồi deploy lại.

## Lưu ý

`data/db.json` chỉ nên giữ làm bản backup/migration. Khi chạy V5, dữ liệu ứng dụng được đọc/ghi từ Supabase.
