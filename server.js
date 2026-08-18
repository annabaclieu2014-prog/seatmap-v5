require('dotenv').config();

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const supabase = require('./supabase');

const PORT = Number(process.env.PORT || 3000);

const TEACHER_PASSWORD =
  process.env.TEACHER_PASSWORD || '123456';

const PUBLIC_BASE_URL =
  String(process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');


/* =========================================================
   EXPRESS + SOCKET.IO
   ========================================================= */

const app = express();

const server =
  http.createServer(app);

const io =
  new Server(server);


/* =========================================================
   MIDDLEWARE
   ========================================================= */

app.use(
  express.json({
    limit: '100kb'
  })
);

app.use(
  express.static(
    path.join(__dirname, 'public')
  )
);


/* =========================================================
   TRANG CHỦ
   ========================================================= */

app.get('/', (req, res) => {

  res.sendFile(
    path.join(
      __dirname,
      'public',
      'index.html'
    )
  );

});


/* =========================================================
   CONFIG
   ========================================================= */

app.get('/api/config', (req, res) => {

  res.json({
    baseUrl: getBaseUrl(req),

    publicBaseUrl:
      PUBLIC_BASE_URL || null
  });

});


/* =========================================================
   HELPER
   ========================================================= */

function id() {

  return crypto
    .randomBytes(8)
    .toString('hex');

}


function norm(value) {

  return String(value || '')
    .trim()
    .toLocaleLowerCase('vi-VN')
    .replace(/\s+/g, ' ');

}


function displayName(fullName) {

  const words =
    String(fullName || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

  if (!words.length) {
    return '';
  }

  if (words.length === 1) {
    return words[0];
  }

  return (
    words[0][0].toUpperCase() +
    '.' +
    words[words.length - 1]
  );

}


function getBaseUrl(req) {

  return (
    PUBLIC_BASE_URL ||
    `${req.protocol}://${req.get('host')}`
  );

}


function studentUrl(req, c) {

  return (
    `${getBaseUrl(req)}` +
    `/student.html?classId=` +
    encodeURIComponent(c.id)
  );

}


/* =========================================================
   KIỂM TRA 48 GHẾ
   ========================================================= */

function isValidSeatId(seatId) {

  return /^T[1-4]-B[1-6]-[TP]$/.test(
    String(seatId || '')
  );

}


function counts(c) {

  const seats =
    c &&
    c.seats &&
    typeof c.seats === 'object'
      ? c.seats
      : {};

  const chosen =
    Object.values(seats)
      .filter(
        seat =>
          seat &&
          typeof seat === 'object' &&
          seat.fullName
      )
      .length;

  return {

    total: 48,

    chosen,

    remaining:
      Math.max(
        0,
        48 - chosen
      )

  };

}


/* =========================================================
   CHUẨN HÓA CLASS
   ========================================================= */

function ensureClass(c) {

  if (!c || typeof c !== 'object') {
    return c;
  }


  c.seats =
    c.seats &&
    typeof c.seats === 'object'
      ? c.seats
      : {};


  c.roles =
    Array.isArray(c.roles)
      ? c.roles
      : [];


  c.seatVersion =
    Number.isInteger(
      Number(c.seatVersion)
    )
      ? Number(c.seatVersion)
      : 0;


  c.currentWeek =
    Math.min(
      4,
      Math.max(
        1,
        Number(c.currentWeek) || 1
      )
    );


  /* -----------------------------------------
     XÓA GHẾ HỎNG
     ----------------------------------------- */

  for (
    const seatId of Object.keys(c.seats)
  ) {

    const seat =
      c.seats[seatId];

    if (
      !seat ||
      typeof seat !== 'object'
    ) {

      delete c.seats[seatId];

    }

  }


  return c;

}


/* =========================================================
   PUBLIC CLASS
   ========================================================= */

function publicClass(c) {

  ensureClass(c);

  return {

    id: c.id,

    className:
      c.className,

    schoolYear:
      c.schoolYear,

    createdAt:
      c.createdAt,

    roles:
      c.roles,

    seats:
      c.seats,

    counts:
      counts(c),

    seatVersion:
      c.seatVersion,

    currentWeek:
      c.currentWeek

  };

}


/* =========================================================
   SUPABASE → OBJECT JAVASCRIPT
   ========================================================= */

function mapRow(row) {

  if (!row) {
    return null;
  }

  return {

    id:
      row.id,

    className:
      row.class_name,

    schoolYear:
      row.school_year,

    createdAt:
      row.created_at,

    seats:
      row.seats &&
      typeof row.seats === 'object'
        ? row.seats
        : {},

    roles:
      Array.isArray(row.roles)
        ? row.roles
        : [],

    seatVersion:
      Number.isInteger(
        Number(row.seat_version)
      )
        ? Number(row.seat_version)
        : 0,

    currentWeek:
      Math.min(
        4,
        Math.max(
          1,
          Number(row.current_week) || 1
        )
      )

  };

}


/* =========================================================
   OBJECT JAVASCRIPT → SUPABASE
   ========================================================= */

function dbFields(c) {

  return {

    id:
      c.id,

    class_name:
      c.className,

    school_year:
      c.schoolYear,

    seats:
      c.seats || {},

    roles:
      c.roles || [],

    seat_version:
      Number(c.seatVersion || 0),

    current_week:
      Number(c.currentWeek || 1)

  };

}


/* =========================================================
   LẤY MỘT LỚP
   ========================================================= */

async function getClass(classId) {

  const {
    data,
    error
  } = await supabase
    .from('classes')
    .select('*')
    .eq('id', classId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;

}


/* =========================================================
   UPDATE CLASS
   =========================================================
   Chỉ có DUY NHẤT một function này.
   
   Optimistic concurrency:
   - đọc seat_version hiện tại
   - update chỉ khi version vẫn giống
   - tăng version lên 1
   
   Nếu 2 điện thoại cùng thao tác:
   - người đầu tiên update thành công
   - người thứ hai nhận null
   ========================================================= */

async function updateClass(c, oldVersion) {

  if (
    !c ||
    !c.id
  ) {

    throw new Error(
      'Dữ liệu lớp không hợp lệ'
    );

  }


  const currentVersion =
    Number(oldVersion || 0);


  const nextVersion =
    currentVersion + 1;


  const seats = {};


  for (
    const [seatId, seat]
    of Object.entries(
      c.seats || {}
    )
  ) {

    if (
      !seat ||
      typeof seat !== 'object'
    ) {

      continue;

    }


    seats[seatId] = {

      ...seat,

      seatVersion:
        nextVersion

    };

  }


  const payload =
    dbFields({

      ...c,

      seats,

      seatVersion:
        nextVersion

    });


  const {
    data,
    error
  } = await supabase

    .from('classes')

    .update(payload)

    .eq(
      'id',
      c.id
    )

    .eq(
      'seat_version',
      currentVersion
    )

    .select('*')

    .maybeSingle();


  if (error) {

    console.error(
      'SUPABASE UPDATE ERROR:',
      error
    );

    throw error;

  }


  /*
   * Không có dòng nào được update
   * = version đã thay đổi
   */

  if (!data) {

    return null;

  }


  return mapRow(data);

}


/* =========================================================
   DELETE CLASS
   =========================================================
   Chỉ có DUY NHẤT một function này.
   ========================================================= */

async function deleteClass(classId) {

  const {
    error
  } = await supabase

    .from('classes')

    .delete()

    .eq(
      'id',
      classId
    );


  if (error) {

    throw error;

  }

}


/* =========================================================
   REALTIME
   ========================================================= */

function broadcast(c) {

  if (!c || !c.id) {
    return;
  }

  io
    .to(c.id)
    .emit(
      'class:update',
      publicClass(c)
    );

}


/* =========================================================
   TEACHER AUTH
   ========================================================= */

function authTeacher(
  req,
  res,
  next
) {

  const token =
    req.headers[
      'x-teacher-token'
    ];


  if (
    !token ||
    token !==
      req.app.locals.teacherToken
  ) {

    return res
      .status(401)
      .json({
        error:
          'Không có quyền giáo viên'
      });

  }


  next();

}


/* =========================================================
   TEACHER LOGIN
   ========================================================= */

app.post(
  '/api/teacher/login',
  (req, res) => {

    const password =
      String(
        req.body.password || ''
      );


    if (
      password !==
      TEACHER_PASSWORD
    ) {

      return res
        .status(401)
        .json({

          error:
            'Mật khẩu giáo viên không đúng'

        });

    }


    const token =
      crypto.randomBytes(32)
        .toString('hex');


    req.app.locals.teacherToken =
      token;


    res.json({
      token
    });

  }
);


/* =========================================================
   DANH SÁCH LỚP
   ========================================================= */

app.get(
  '/api/classes',
  async (req, res) => {

    try {

      const {
        data,
        error
      } = await supabase

        .from('classes')

        .select('*')

        .order(
          'created_at',
          {
            ascending: true
          }
        );


      if (error) {
        throw error;
      }


      const classes =
        (data || [])
          .map(row => {

            const c =
              mapRow(row);


            return {

              id:
                c.id,

              className:
                c.className,

              schoolYear:
                c.schoolYear,

              createdAt:
                c.createdAt,

              counts:
                counts(c),

              currentWeek:
                c.currentWeek

            };

          });


      res.json(classes);

    } catch (error) {

      console.error(
        'GET /api/classes:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không đọc được database Supabase.'

        });

    }

  }
);


/* =========================================================
   LẤY CHI TIẾT LỚP
   ========================================================= */

app.get(
  '/api/classes/:id',
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      res.json(
        publicClass(c)
      );

    } catch (error) {

      console.error(
        'GET CLASS:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không đọc được lớp từ Supabase.'

        });

    }

  }
);


/* =========================================================
   TẠO LỚP
   ========================================================= */

app.post(
  '/api/teacher/classes',
  authTeacher,
  async (req, res) => {

    try {

      const className =
        String(
          req.body.className || ''
        ).trim();


      const schoolYear =
        String(
          req.body.schoolYear || ''
        ).trim();


      if (
        !className ||
        !schoolYear
      ) {

        return res
          .status(400)
          .json({

            error:
              'Vui lòng nhập tên lớp và năm học'

          });

      }


      const c = {

        id:
          id(),

        className,

        schoolYear,

        seats: {},

        roles: [],

        seatVersion: 0,

        currentWeek: 1

      };


      const {
        data,
        error
      } = await supabase

        .from('classes')

        .insert(
          dbFields(c)
        )

        .select('*')

        .single();


      if (error) {

        if (
          error.code ===
          '23505'
        ) {

          return res
            .status(409)
            .json({

              error:
                'ID lớp đã tồn tại, hãy thử lại.'

            });

        }


        throw error;

      }


      const saved =
        mapRow(data);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'CREATE CLASS:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không tạo được lớp trên Supabase.'

        });

    }

  }
);


/* =========================================================
   SỬA TÊN LỚP / NĂM HỌC
   ========================================================= */

app.patch(
  '/api/teacher/classes/:id',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const className =
        String(
          req.body.className || ''
        ).trim();


      const schoolYear =
        String(
          req.body.schoolYear || ''
        ).trim();


      if (
        !className ||
        !schoolYear
      ) {

        return res
          .status(400)
          .json({

            error:
              'Tên lớp và năm học không được để trống'

          });

      }


      const old =
        c.seatVersion;


      c.className =
        className;

      c.schoolYear =
        schoolYear;


      const saved =
        await updateClass(
          c,
          old
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Dữ liệu vừa thay đổi. Vui lòng bấm Cập nhật rồi thử lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'PATCH CLASS:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không cập nhật được lớp.'

        });

    }

  }
);


/* =========================================================
   XÓA LỚP
   ========================================================= */

app.delete(
  '/api/teacher/classes/:id',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      if (!row) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      await deleteClass(
        req.params.id
      );


      io
        .to(req.params.id)
        .emit(
          'class:deleted'
        );


      res.json({
        ok: true
      });

    } catch (error) {

      console.error(
        'DELETE CLASS:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không xóa được lớp.'

        });

    }

  }
);


/* =========================================================
   RESET LỚP
   ========================================================= */

app.post(
  '/api/teacher/classes/:id/reset',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const old =
        c.seatVersion;


      c.seats = {};

      c.currentWeek = 1;


      const saved =
        await updateClass(
          c,
          old
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Lớp vừa được thay đổi. Hãy tải lại rồi reset lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'RESET CLASS:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không reset được lớp.'

        });

    }

  }
);


/* =========================================================
   CHUYỂN TUẦN
   ========================================================= */

app.post(
  '/api/teacher/classes/:id/week',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const week =
        Math.trunc(
          Number(
            req.body.week
          )
        );


      if (
        ![1, 2, 3, 4]
          .includes(week)
      ) {

        return res
          .status(400)
          .json({

            error:
              'Tuần chỉ được từ 1 đến 4'

          });

      }


      const old =
        c.seatVersion;


      c.currentWeek =
        week;


      const saved =
        await updateClass(
          c,
          old
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Dữ liệu vừa thay đổi. Vui lòng cập nhật lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'SET WEEK:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không chuyển tuần được.'

        });

    }

  }
);


/* =========================================================
   CHUYỂN TUẦN TIẾP THEO
   ========================================================= */

app.post(
  '/api/teacher/classes/:id/week/next',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const old =
        c.seatVersion;


      c.currentWeek =
        (
          Number(
            c.currentWeek
          ) || 1
        ) % 4 + 1;


      const saved =
        await updateClass(
          c,
          old
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Dữ liệu vừa thay đổi. Vui lòng cập nhật lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'NEXT WEEK:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không chuyển tuần được.'

        });

    }

  }
);


/* =========================================================
   THÊM CHỨC VỤ
   ========================================================= */

app.post(
  '/api/teacher/classes/:id/roles',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const name =
        String(
          req.body.name || ''
        ).trim();


      if (
        name.length < 2 ||
        name.length > 60
      ) {

        return res
          .status(400)
          .json({

            error:
              'Tên chức vụ không hợp lệ'

          });

      }


      const exists =
        c.roles.some(
          role =>
            norm(role.name) ===
            norm(name)
        );


      if (exists) {

        return res
          .status(409)
          .json({

            error:
              'Chức vụ này đã tồn tại'

          });

      }


      const old =
        c.seatVersion;


      c.roles.push({

        id:
          id(),

        name

      });


      const saved =
        await updateClass(
          c,
          old
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Dữ liệu vừa thay đổi. Vui lòng cập nhật lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'ADD ROLE:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không thêm được chức vụ.'

        });

    }

  }
);


/* =========================================================
   XÓA CHỨC VỤ
   ========================================================= */

app.delete(
  '/api/teacher/classes/:id/roles/:roleId',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const old =
        c.seatVersion;


      c.roles =
        c.roles.filter(
          role =>
            role.id !==
            req.params.roleId
        );


      /*
       * Xóa chức vụ khỏi ghế
       */

      Object.values(
        c.seats
      ).forEach(seat => {

        if (
          seat &&
          seat.roleId ===
            req.params.roleId
        ) {

          delete seat.roleId;

          delete seat.roleName;

        }

      });


      const saved =
        await updateClass(
          c,
          old
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Dữ liệu vừa thay đổi. Vui lòng cập nhật lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'DELETE ROLE:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không xóa được chức vụ.'

        });

    }

  }
);


/* =========================================================
   GIÁO VIÊN SỬA THÔNG TIN GHẾ
   ========================================================= */

app.patch(
  '/api/teacher/classes/:id/seats/:seatId',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const seatId =
        req.params.seatId;


      if (!isValidSeatId(seatId)) {

        return res
          .status(400)
          .json({

            error:
              'Mã ghế không hợp lệ'

          });

      }


      const seat =
        c.seats[seatId];


      if (!seat) {

        return res
          .status(404)
          .json({

            error:
              'Ghế chưa có học sinh'

          });

      }


      /* -----------------------------------------
         ĐỔI TÊN
         ----------------------------------------- */

      if (
        req.body.fullName !==
        undefined
      ) {

        const fullName =
          String(
            req.body.fullName || ''
          ).trim();


        if (
          fullName.length < 2 ||
          fullName.length > 80
        ) {

          return res
            .status(400)
            .json({

              error:
                'Tên học sinh không hợp lệ'

            });

        }


        const duplicate =
          Object.entries(
            c.seats
          ).find(
            ([sid, s]) =>

              sid !== seatId &&

              s &&
              typeof s === 'object' &&

              norm(s.fullName) ===
                norm(fullName)
          );


        if (duplicate) {

          return res
            .status(409)
            .json({

              error:
                'Học sinh này đã có chỗ khác trong lớp.'

            });

        }


        seat.fullName =
          fullName;


        seat.displayName =
          displayName(
            fullName
          );

      }


      /* -----------------------------------------
         ĐỔI CHỨC VỤ
         ----------------------------------------- */

      if (
        req.body.roleId !==
        undefined
      ) {

        const role =
          c.roles.find(
            r =>
              r.id ===
              req.body.roleId
          );


        if (
          req.body.roleId &&
          !role
        ) {

          return res
            .status(400)
            .json({

              error:
                'Chức vụ không tồn tại'

            });

        }


        if (role) {

          seat.roleId =
            role.id;

          seat.roleName =
            role.name;

        } else {

          delete seat.roleId;

          delete seat.roleName;

        }

      }


      const saved =
        await updateClass(
          c,
          c.seatVersion
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Dữ liệu vừa thay đổi. Vui lòng tải lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'EDIT SEAT:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không cập nhật được ghế.'

        });

    }

  }
);


/* =========================================================
   GIÁO VIÊN XÓA HỌC SINH KHỎI GHẾ
   ========================================================= */

app.delete(
  '/api/teacher/classes/:id/seats/:seatId',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .json({

            error:
              'Không tìm thấy lớp'

          });

      }


      const seatId =
        req.params.seatId;


      if (!isValidSeatId(seatId)) {

        return res
          .status(400)
          .json({

            error:
              'Mã ghế không hợp lệ'

          });

      }


      if (
        !c.seats[seatId]
      ) {

        return res
          .status(404)
          .json({

            error:
              'Ghế đang trống'

          });

      }


      delete c.seats[seatId];


      const saved =
        await updateClass(
          c,
          c.seatVersion
        );


      if (!saved) {

        return res
          .status(409)
          .json({

            error:
              'Dữ liệu vừa thay đổi. Vui lòng tải lại.'

          });

      }


      broadcast(saved);


      res.json(
        publicClass(saved)
      );

    } catch (error) {

      console.error(
        'DELETE SEAT:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không xóa được vị trí.'

        });

    }

  }
);


/* =========================================================
   XOAY TỔ THEO TUẦN
   ========================================================= */

function rotateTeam(
  baseTeam,
  week
) {

  return (
    (
      baseTeam -
      week +
      4
    ) % 4
  ) + 1;

}


/* =========================================================
   XUẤT CSV
   ========================================================= */

app.get(
  '/api/teacher/classes/:id/export.csv',
  authTeacher,
  async (req, res) => {

    try {

      const row =
        await getClass(
          req.params.id
        );


      const c =
        mapRow(row);


      if (!c) {

        return res
          .status(404)
          .send(
            'Không tìm thấy lớp'
          );

      }


      const rows = [[

        'Tổ gốc',

        'Bàn',

        'Ghế',

        'Họ tên',

        'Tên hiển thị',

        'Chức vụ',

        'Tuần 1 - vị trí',

        'Tuần 2 - vị trí',

        'Tuần 3 - vị trí',

        'Tuần 4 - vị trí',

        'Thời gian chọn'

      ]];


      for (
        let team = 1;
        team <= 4;
        team++
      ) {

        for (
          let table = 1;
          table <= 6;
          table++
        ) {

          for (
            const position
            of ['T', 'P']
          ) {

            const seatId =
              `T${team}-B${table}-${position}`;


            const seat =
              c.seats[seatId];


            rows.push([

              `Tổ ${team}`,

              `Bàn ${table}`,

              position === 'T'
                ? 'Trái'
                : 'Phải',

              seat
                ? seat.fullName
                : '',

              seat
                ? seat.displayName
                : '',

              seat &&
              seat.roleName
                ? seat.roleName
                : '',

              seat
                ? `Tổ ${rotateTeam(team, 1)}`
                : '',

              seat
                ? `Tổ ${rotateTeam(team, 2)}`
                : '',

              seat
                ? `Tổ ${rotateTeam(team, 3)}`
                : '',

              seat
                ? `Tổ ${rotateTeam(team, 4)}`
                : '',

              seat &&
              seat.chosenAt
                ? seat.chosenAt
                : ''

            ]);

          }

        }

      }


      const csv =
        '\uFEFF' +

        rows
          .map(row =>
            row
              .map(
                value =>
                  '"' +
                  String(
                    value ?? ''
                  )
                  .replace(
                    /"/g,
                    '""'
                  ) +
                  '"'
              )
              .join(',')
          )
          .join('\r\n');


      res.setHeader(
        'Content-Type',
        'text/csv; charset=utf-8'
      );


      const safeClass =
        encodeURIComponent(
          c.className
        );


      const safeYear =
        encodeURIComponent(
          c.schoolYear
        );


      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeClass}_${safeYear}_danh_sach_to.csv"`
      );


      res.send(csv);

    } catch (error) {

      console.error(
        'EXPORT CSV:',
        error
      );


      res
        .status(500)
        .send(
          'Không xuất được danh sách.'
        );

    }

  }
);


/* =========================================================
   HỌC SINH CHỌN GHẾ
   ========================================================= */

app.post(
  '/api/classes/:id/choose',
  async (req, res) => {

    try {

      const classId =
        req.params.id;


      const seatId =
        String(
          req.body.seatId || ''
        ).trim();


      const fullName =
        String(
          req.body.fullName || ''
        ).trim();


      const clientToken =
        String(
          req.body.clientToken || ''
        ).trim();


      /* -----------------------------------------
         KIỂM TRA GHẾ
         ----------------------------------------- */

      if (
        !isValidSeatId(
          seatId
        )
      ) {

        return res
          .status(400)
          .json({

            error:
              'Ghế không hợp lệ'

          });

      }


      /* -----------------------------------------
         KIỂM TRA TÊN
         ----------------------------------------- */

      if (
        fullName.length < 2 ||
        fullName.length > 80
      ) {

        return res
          .status(400)
          .json({

            error:
              'Tên học sinh không hợp lệ'

          });

      }


      /* -----------------------------------------
         KIỂM TRA THIẾT BỊ
         ----------------------------------------- */

      if (!clientToken) {

        return res
          .status(400)
          .json({

            error:
              'Thiếu mã thiết bị'

          });

      }


      /*
       * Thử tối đa 2 lần.
       *
       * Trường hợp:
       *
       * Điện thoại A đọc version 5
       * Điện thoại B đọc version 5
       *
       * A update → version 6
       * B update → thất bại
       *
       * B đọc lại version 6
       * và kiểm tra ghế lần nữa.
       */

      for (
        let attempt = 0;
        attempt < 2;
        attempt++
      ) {

        const row =
          await getClass(
            classId
          );


        const c =
          mapRow(row);


        if (!c) {

          return res
            .status(404)
            .json({

              error:
                'Không tìm thấy lớp'

            });

        }


        /* -----------------------------------------
           CHỈ CHO CHỌN Ở TUẦN 1
           ----------------------------------------- */

        if (
          c.currentWeek !== 1
        ) {

          return res
            .status(409)
            .json({

              error:
                'Lớp hiện không ở Tuần 1. Học sinh chỉ chọn chỗ ở Tuần 1.'

            });

        }


        /* -----------------------------------------
           GHẾ ĐÃ CÓ NGƯỜI
           ----------------------------------------- */

        if (
          c.seats[seatId]
        ) {

          return res
            .status(409)
            .json({

              error:
                'Ghế này vừa được chọn. Vui lòng chọn ghế khác.'

            });

        }


        /* -----------------------------------------
           THIẾT BỊ ĐÃ CHỌN CHỖ
           ----------------------------------------- */

        const alreadyChosen =
          Object.values(
            c.seats
          ).find(
            seat =>
              seat &&
              typeof seat === 'object' &&
              seat.clientToken ===
                clientToken
          );


        if (alreadyChosen) {

          return res
            .status(409)
            .json({

              error:
                'Thiết bị này đã đăng ký một chỗ cho lớp này. Mỗi học sinh chỉ được chọn một chỗ.'

            });

        }


        /* -----------------------------------------
           HỌC SINH ĐÃ CÓ CHỖ
           ----------------------------------------- */

        const duplicateStudent =
          Object.values(
            c.seats
          ).find(
            seat =>
              seat &&
              typeof seat === 'object' &&
              norm(
                seat.fullName
              ) ===
              norm(
                fullName
              )
          );


        if (
          duplicateStudent
        ) {

          return res
            .status(409)
            .json({

              error:
                'Học sinh này đã có chỗ ngồi trong lớp.'

            });

        }


        /* -----------------------------------------
           TẠO GHẾ MỚI
           ----------------------------------------- */

        c.seats[seatId] = {

          fullName,

          displayName:
            displayName(
              fullName
            ),

          seatId,

          chosenAt:
            new Date()
              .toISOString(),

          clientToken

        };


        const saved =
          await updateClass(
            c,
            c.seatVersion
          );


        /*
         * Update thành công
         */

        if (saved) {

          broadcast(saved);

          return res.json(
            publicClass(saved)
          );

        }


        /*
         * Update thất bại
         * do người khác vừa thay đổi.
         *
         * Vòng for sẽ đọc lại database.
         */

      }


      return res
        .status(409)
        .json({

          error:
            'Có người vừa chọn ghế. Vui lòng tải lại sơ đồ và chọn ghế khác.'

        });

    } catch (error) {

      console.error(
        'CHOOSE SEAT ERROR:',
        error
      );


      res
        .status(500)
        .json({

          error:
            'Không lưu được lựa chọn vào Supabase.'

        });

    }

  }
);


/* =========================================================
   SOCKET.IO
   ========================================================= */

io.on(
  'connection',
  socket => {

    console.log(
      'Socket connected:',
      socket.id
    );


    socket.on(
      'class:join',
      classId => {

        if (
          typeof classId !==
          'string'
        ) {

          return;

        }


        if (
          !classId.trim()
        ) {

          return;

        }


        socket.join(
          classId
        );

      }
    );


    socket.on(
      'class:leave',
      classId => {

        if (
          typeof classId !==
          'string'
        ) {

          return;

        }


        socket.leave(
          classId
        );

      }
    );


    socket.on(
      'disconnect',
      () => {

        console.log(
          'Socket disconnected:',
          socket.id
        );

      }
    );

  }
);


/* =========================================================
   ERROR HANDLER
   ========================================================= */

app.use(
  (err, req, res, next) => {

    console.error(
      'EXPRESS ERROR:',
      err
    );


    if (
      res.headersSent
    ) {

      return next(err);

    }


    res
      .status(500)
      .json({

        error:
          'Lỗi máy chủ.'

      });

  }
);


/* =========================================================
   START SERVER
   ========================================================= */

server.listen(
  PORT,
  () => {

    console.log(
      '=========================================='
    );

    console.log(
      'SeatMap V5 — Supabase'
    );

    console.log(
      `Server: http://localhost:${PORT}`
    );

    console.log(
      `Teacher password: ${
        TEACHER_PASSWORD
          ? 'ĐÃ CẤU HÌNH'
          : 'CHƯA CẤU HÌNH'
      }`
    );

    console.log(
      '48 seats: ENABLED'
    );

    console.log(
      'Realtime: ENABLED'
    );

    console.log(
      '=========================================='
    );

  }
);