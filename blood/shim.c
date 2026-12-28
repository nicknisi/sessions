#include <sqlite3.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// Minimal C shim over system libsqlite3 so Blood gets full FTS5 (UNINDEXED,
// porter unicode61, bm25, snippet) and WAL compatibility with existing
// ~/.cache/sessions/index.db and ~/.local/share/sessions/memory.db.

int32_t sessions_sql_open_ro(const char *path, uint64_t *out_db) {
    sqlite3 *db = NULL;
    int rc = sqlite3_open_v2(path, &db, SQLITE_OPEN_READONLY, NULL);
    if (rc != SQLITE_OK) {
        if (db) sqlite3_close(db);
        *out_db = 0;
        return rc;
    }
    sqlite3_busy_timeout(db, 5000);
    *out_db = (uint64_t)(uintptr_t)db;
    return SQLITE_OK;
}

int32_t sessions_sql_open_rw(const char *path, uint64_t *out_db) {
    sqlite3 *db = NULL;
    int rc = sqlite3_open_v2(
        path,
        &db,
        SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE,
        NULL
    );
    if (rc != SQLITE_OK) {
        if (db) sqlite3_close(db);
        *out_db = 0;
        return rc;
    }
    sqlite3_busy_timeout(db, 5000);
    *out_db = (uint64_t)(uintptr_t)db;
    return SQLITE_OK;
}

void sessions_sql_close(uint64_t db_h) {
    if (db_h) sqlite3_close((sqlite3 *)(uintptr_t)db_h);
}

int32_t sessions_sql_exec(uint64_t db_h, const char *sql) {
    return sqlite3_exec((sqlite3 *)(uintptr_t)db_h, sql, NULL, NULL, NULL);
}

int32_t sessions_sql_prepare(uint64_t db_h, const char *sql, int32_t sql_len, uint64_t *out_stmt) {
    sqlite3_stmt *st = NULL;
    int rc = sqlite3_prepare_v2((sqlite3 *)(uintptr_t)db_h, sql, sql_len, &st, NULL);
    if (rc != SQLITE_OK) {
        *out_stmt = 0;
        return rc;
    }
    *out_stmt = (uint64_t)(uintptr_t)st;
    return SQLITE_OK;
}

int32_t sessions_sql_bind_text(uint64_t st_h, int32_t idx, const uint8_t *s, int32_t len) {
    static const char empty = '\0';
    const char *ptr = (s && len > 0) ? (const char *)s : &empty;
    return sqlite3_bind_text((sqlite3_stmt *)(uintptr_t)st_h, idx, ptr, len, SQLITE_TRANSIENT);
}

int32_t sessions_sql_bind_i64(uint64_t st_h, int32_t idx, int64_t val) {
    return sqlite3_bind_int64((sqlite3_stmt *)(uintptr_t)st_h, idx, val);
}

int64_t sessions_sql_last_insert_rowid(uint64_t db_h) {
    return (int64_t)sqlite3_last_insert_rowid((sqlite3 *)(uintptr_t)db_h);
}

int32_t sessions_sql_step(uint64_t st_h) {
    return sqlite3_step((sqlite3_stmt *)(uintptr_t)st_h);
}

void sessions_sql_reset(uint64_t st_h) {
    if (st_h) {
        sqlite3_reset((sqlite3_stmt *)(uintptr_t)st_h);
        sqlite3_clear_bindings((sqlite3_stmt *)(uintptr_t)st_h);
    }
}

void sessions_sql_finalize(uint64_t st_h) {
    if (st_h) sqlite3_finalize((sqlite3_stmt *)(uintptr_t)st_h);
}

int32_t sessions_sql_col_type(uint64_t st_h, int32_t col) {
    return sqlite3_column_type((sqlite3_stmt *)(uintptr_t)st_h, col);
}

int64_t sessions_sql_col_i64(uint64_t st_h, int32_t col) {
    return sqlite3_column_int64((sqlite3_stmt *)(uintptr_t)st_h, col);
}

double sessions_sql_col_f64(uint64_t st_h, int32_t col) {
    return sqlite3_column_double((sqlite3_stmt *)(uintptr_t)st_h, col);
}

int32_t sessions_sql_col_len(uint64_t st_h, int32_t col) {
    sqlite3_stmt *st = (sqlite3_stmt *)(uintptr_t)st_h;
    const unsigned char *p = sqlite3_column_text(st, col);
    return p ? sqlite3_column_bytes(st, col) : 0;
}

int32_t sessions_sql_col_copy(uint64_t st_h, int32_t col, uint8_t *dst, int32_t cap) {
    sqlite3_stmt *st = (sqlite3_stmt *)(uintptr_t)st_h;
    const unsigned char *p = sqlite3_column_text(st, col);
    if (!p) return 0;
    int32_t n = sqlite3_column_bytes(st, col);
    if (n > cap) n = cap;
    if (n > 0) memcpy(dst, p, (size_t)n);
    return n;
}

int32_t sessions_sql_errmsg(uint64_t db_h, uint8_t *dst, int32_t cap) {
    const char *msg = db_h ? sqlite3_errmsg((sqlite3 *)(uintptr_t)db_h) : "database closed";
    if (!msg || cap <= 0) return 0;
    size_t n = strlen(msg);
    if ((int32_t)n > cap) n = (size_t)cap;
    memcpy(dst, msg, n);
    return (int32_t)n;
}

#include <unistd.h>
int32_t sessions_sql_getcwd(uint8_t *dst, int32_t cap) {
    if (!dst || cap <= 0) return 0;
    if (!getcwd((char *)dst, (size_t)cap)) return 0;
    return (int32_t)strlen((const char *)dst);
}

int32_t sessions_sql_bind_f64(uint64_t st_h, int32_t idx, double val) {
    return sqlite3_bind_double((sqlite3_stmt *)(uintptr_t)st_h, idx, val);
}

#include <time.h>
#include <stdio.h>

int64_t sessions_sql_now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_REALTIME, &ts);
    return (int64_t)ts.tv_sec * 1000LL + (int64_t)(ts.tv_nsec / 1000000LL);
}

int64_t sessions_sql_parse_iso_ms(const uint8_t *s, int32_t len) {
    if (!s || len < 10) return -1;
    char buf[64];
    int32_t n = len < 63 ? len : 63;
    memcpy(buf, s, (size_t)n);
    buf[n] = '\0';

    int y = 0, mo = 0, d = 0, h = 0, mi = 0, sec = 0;
    int matched = sscanf(buf, "%4d-%2d-%2d", &y, &mo, &d);
    if (matched < 3) return -1;
    int32_t ms = 0;
    int tz_offset_sec = 0;
    if (n >= 19 && (buf[10] == 'T' || buf[10] == ' ')) {
        if (sscanf(buf + 11, "%2d:%2d:%2d", &h, &mi, &sec) < 3) return -1;
        const char *p = buf + 19;
        if (*p == '.') {
            p++;
            int scale = 100;
            while (*p >= '0' && *p <= '9') {
                if (scale > 0) { ms += (*p - '0') * scale; scale /= 10; }
                p++;
            }
        }
        if (*p == '+' || *p == '-') {
            int sign = (*p == '+') ? 1 : -1;
            int tzh = 0, tzm = 0;
            if (sscanf(p + 1, "%2d:%2d", &tzh, &tzm) >= 2 || sscanf(p + 1, "%2d%2d", &tzh, &tzm) >= 2) {
                tz_offset_sec = sign * (tzh * 3600 + tzm * 60);
            }
        }
    }
    struct tm t;
    memset(&t, 0, sizeof(t));
    t.tm_year = y - 1900;
    t.tm_mon = mo - 1;
    t.tm_mday = d;
    t.tm_hour = h;
    t.tm_min = mi;
    t.tm_sec = sec;
    time_t epoch = timegm(&t) - tz_offset_sec;
    return (int64_t)epoch * 1000LL + (int64_t)ms;
}

int32_t sessions_sql_local_hour(int64_t epoch_ms) {
    if (epoch_ms < 0) return -1;
    time_t sec = (time_t)(epoch_ms / 1000LL);
    struct tm lt;
    if (!localtime_r(&sec, &lt)) return -1;
    return (int32_t)lt.tm_hour;
}

int32_t sessions_sql_epoch_ms_to_iso(int64_t epoch_ms, uint8_t *dst, int32_t cap) {
    if (!dst || cap < 25 || epoch_ms < 0) return 0;
    time_t sec = (time_t)(epoch_ms / 1000LL);
    int32_t ms = (int32_t)(epoch_ms % 1000LL);
    if (ms < 0) { ms += 1000; sec -= 1; }
    struct tm ut;
    if (!gmtime_r(&sec, &ut)) return 0;
    return snprintf(
        (char *)dst,
        (size_t)cap,
        "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
        ut.tm_year + 1900, ut.tm_mon + 1, ut.tm_mday,
        ut.tm_hour, ut.tm_min, ut.tm_sec, ms
    );
}
