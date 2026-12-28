#ifndef _WIN32
#define _GNU_SOURCE
#define _DEFAULT_SOURCE
#endif
#include <stdlib.h>
#include <sqlite3.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include <math.h>

// Minimal C shim over vendored SQLite 3 amalgamation so Blood gets full FTS5 (UNINDEXED,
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

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <io.h>
#include <direct.h>
#else
#include <unistd.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
#endif
#endif

int32_t sessions_sql_getcwd(uint8_t *dst, int32_t cap) {
    if (!dst || cap <= 0) return 0;
#ifdef _WIN32
    if (!_getcwd((char *)dst, (int)cap)) return 0;
#else
    if (!getcwd((char *)dst, (size_t)cap)) return 0;
#endif
    return (int32_t)strlen((const char *)dst);
}

int32_t sessions_sql_bind_f64(uint64_t st_h, int32_t idx, double val) {
    return sqlite3_bind_double((sqlite3_stmt *)(uintptr_t)st_h, idx, val);
}

#include <time.h>
#include <stdio.h>

int64_t sessions_sql_now_ms(void) {
#ifdef _WIN32
    FILETIME ft;
    GetSystemTimeAsFileTime(&ft);
    uint64_t ticks = ((uint64_t)ft.dwHighDateTime << 32) | (uint64_t)ft.dwLowDateTime;
    return (int64_t)((ticks - 116444736000000000ULL) / 10000ULL);
#else
    struct timespec ts;
    clock_gettime(CLOCK_REALTIME, &ts);
    return (int64_t)ts.tv_sec * 1000LL + (int64_t)(ts.tv_nsec / 1000000LL);
#endif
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
#ifdef _WIN32
    time_t epoch = _mkgmtime(&t) - tz_offset_sec;
#else
    time_t epoch = timegm(&t) - tz_offset_sec;
#endif
    return (int64_t)epoch * 1000LL + (int64_t)ms;
}

int32_t sessions_sql_local_hour(int64_t epoch_ms) {
    if (epoch_ms < 0) return -1;
    time_t sec = (time_t)(epoch_ms / 1000LL);
    struct tm lt;
#ifdef _WIN32
    if (localtime_s(&lt, &sec) != 0) return -1;
#else
    if (!localtime_r(&sec, &lt)) return -1;
#endif
    return (int32_t)lt.tm_hour;
}

int32_t sessions_sql_epoch_ms_to_iso(int64_t epoch_ms, uint8_t *dst, int32_t cap) {
    if (!dst || cap < 25 || epoch_ms < 0) return 0;
    time_t sec = (time_t)(epoch_ms / 1000LL);
    int32_t ms = (int32_t)(epoch_ms % 1000LL);
    if (ms < 0) { ms += 1000; sec -= 1; }
    struct tm ut;
#ifdef _WIN32
    if (gmtime_s(&ut, &sec) != 0) return 0;
#else
    if (!gmtime_r(&sec, &ut)) return 0;
#endif
    return snprintf(
        (char *)dst,
        (size_t)cap,
        "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
        ut.tm_year + 1900, ut.tm_mon + 1, ut.tm_mday,
        ut.tm_hour, ut.tm_min, ut.tm_sec, ms
    );
}

int32_t sessions_sql_isatty(int32_t fd) {
#ifdef _WIN32
    return _isatty(fd) ? 1 : 0;
#else
    return isatty(fd) ? 1 : 0;
#endif
}

int32_t sessions_sql_chdir(const char *path) {
#ifdef _WIN32
    return _chdir(path);
#else
    return chdir(path);
#endif
}

int32_t sessions_sql_self_exe(uint8_t *dst, int32_t cap) {
    if (!dst || cap <= 1) return 0;
#ifdef _WIN32
    DWORD n = GetModuleFileNameA(NULL, (LPSTR)dst, (DWORD)(cap - 1));
    if (n == 0 || n >= (DWORD)(cap - 1)) return 0;
    dst[n] = '\0';
    return (int32_t)n;
#elif defined(__APPLE__)
    uint32_t size = (uint32_t)cap;
    if (_NSGetExecutablePath((char *)dst, &size) != 0) return 0;
    size_t n = strlen((const char *)dst);
    return (int32_t)n;
#else
    ssize_t n = readlink("/proc/self/exe", (char *)dst, (size_t)(cap - 1));
    if (n <= 0) return 0;
    dst[n] = '\0';
    return (int32_t)n;
#endif
}

int32_t sessions_sql_bind_blob(uint64_t st_h, int32_t idx, const uint8_t *data, int32_t len) {
    return sqlite3_bind_blob((sqlite3_stmt *)(uintptr_t)st_h, idx, (const void *)data, len, SQLITE_TRANSIENT);
}

int32_t sessions_sql_col_blob_copy(uint64_t st_h, int32_t col, uint8_t *dst, int32_t cap) {
    sqlite3_stmt *st = (sqlite3_stmt *)(uintptr_t)st_h;
    const void *p = sqlite3_column_blob(st, col);
    if (!p) return 0;
    int n = sqlite3_column_bytes(st, col);
    if (n > cap) n = cap;
    if (n > 0) memcpy(dst, p, (size_t)n);
    return n;
}

double sessions_sql_sqrt(double x) {
    return x > 0.0 ? sqrt(x) : 0.0;
}

void sessions_sql_f64_to_f32_le(double v, uint8_t *dst) {
    float f = (float)v;
    uint32_t bits = 0;
    memcpy(&bits, &f, 4);
    dst[0] = (uint8_t)(bits & 0xFFu);
    dst[1] = (uint8_t)((bits >> 8) & 0xFFu);
    dst[2] = (uint8_t)((bits >> 16) & 0xFFu);
    dst[3] = (uint8_t)((bits >> 24) & 0xFFu);
}

double sessions_sql_f32_le_to_f64(const uint8_t *src) {
    uint32_t bits = ((uint32_t)src[0])
        | ((uint32_t)src[1] << 8)
        | ((uint32_t)src[2] << 16)
        | ((uint32_t)src[3] << 24);
    float f = 0.0f;
    memcpy(&f, &bits, 4);
    return (double)f;
}

static char s_cached_tz[128] = "";

int32_t sessions_sql_local_parts(int64_t epoch_ms, const char *tz, int32_t *out6) {
    if (!out6) return 0;
    time_t secs = (time_t)(epoch_ms / 1000);
    struct tm tm_buf;
    int ok = 0;
    if (tz && (strcmp(tz, "UTC") == 0 || strcmp(tz, "GMT") == 0)) {
#ifdef _WIN32
        ok = (gmtime_s(&tm_buf, &secs) == 0);
#else
        ok = (gmtime_r(&secs, &tm_buf) != NULL);
#endif
    } else {
        if (tz && tz[0] != '\0' && strcmp(s_cached_tz, tz) != 0) {
#ifdef _WIN32
            _putenv_s("TZ", tz);
            _tzset();
#else
            setenv("TZ", tz, 1);
            tzset();
#endif
            snprintf(s_cached_tz, sizeof(s_cached_tz), "%s", tz);
        }
#ifdef _WIN32
        ok = (localtime_s(&tm_buf, &secs) == 0);
#else
        ok = (localtime_r(&secs, &tm_buf) != NULL);
#endif
    }
    if (!ok) return 0;
    out6[0] = tm_buf.tm_year + 1900;
    out6[1] = tm_buf.tm_mon + 1;
    out6[2] = tm_buf.tm_mday;
    out6[3] = tm_buf.tm_wday;
    out6[4] = tm_buf.tm_hour;
    out6[5] = tm_buf.tm_min;
    return 1;
}

static int64_t s_embed_fail_until_ms = 0;

int32_t sessions_sql_embed_cooldown_active(int64_t now_ms) {
    return (s_embed_fail_until_ms > now_ms) ? 1 : 0;
}

void sessions_sql_embed_mark_failed(int64_t now_ms, int64_t cooldown_ms) {
    s_embed_fail_until_ms = now_ms + cooldown_ms;
}

void sessions_sql_embed_clear_cooldown(void) {
    s_embed_fail_until_ms = 0;
}
