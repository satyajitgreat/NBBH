"""Exercise the actual Expo-prefixed C API in a disposable working directory."""
import ctypes as c
import json, os, re, sys

if not __debug__:
    raise RuntimeError("The native test requires integrity assertions")
request = json.load(sys.stdin)
key = request["key"]
assert re.fullmatch("[0-9a-f]{64}", key)
lib = c.CDLL(os.environ["TEST_SQLCIPHER_LIB"])
ptr, text, num = c.c_void_p, c.c_char_p, c.c_int

def api(name, result, *args):
    method = getattr(lib, "exsqlite3_" + name)
    method.restype = result
    method.argtypes = args
    return method

db = ptr()
if api("open", num, text, c.POINTER(ptr))(b"counter.db", c.byref(db)) != 0:
    raise RuntimeError("Could not open disposable database")
prepare = api("prepare_v2", num, ptr, text, num, c.POINTER(ptr), ptr)
bind = api("bind_text", num, ptr, num, text, num, ptr)
bind_integer = api("bind_int64", num, ptr, num, c.c_int64)
step = api("step", num, ptr)
columns = api("column_count", num, ptr)
value = api("column_text", text, ptr, num)
finalize = api("finalize", num, ptr)

def check(rc):
    if rc == 26 and request["mode"] == "wrong":
        os._exit(43)
    if rc != 0:
        raise RuntimeError(f"Expo database status {rc}")

def execute(sql, args=()):
    stmt = ptr()
    check(prepare(db, sql.encode(), -1, c.byref(stmt), None))
    rows = []
    try:
        for i, item in enumerate(args, 1):
            if isinstance(item, int):
                check(bind_integer(stmt, i, item))
            else:
                check(bind(stmt, i, item.encode(), -1, ptr(-1)))
        while True:
            rc = step(stmt)
            if rc == 101:
                return rows
            if rc != 100:
                check(rc)
            rows.append([value(stmt,i).decode() for i in range(columns(stmt))])
    finally:
        finalize(stmt)

execute("PRAGMA key = '" + key + "'")
version = execute("PRAGMA cipher_version")
assert version and version[0][0], "Native SQLCipher required"
execute("SELECT count(*) FROM sqlite_master")
assert request["mode"] != "wrong"
execute("PRAGMA synchronous=FULL")
for sql in request["schema"]:
    execute(sql)
execute("BEGIN IMMEDIATE")
for sql, args in request["statements"]:
    execute(sql, args)
if request["mode"] == "crash":
    os._exit(42)
execute("COMMIT")
if request["mode"] == "killed-after-commit":
    os._exit(44)
assert execute("PRAGMA integrity_check") == [["ok"]]
assert not execute("PRAGMA cipher_integrity_check")
print(json.dumps({"cipher":version[0][0],"books":execute("select owner,book from offline"),
  "receipts":execute("select owner,number,receipt from offline_ack"),
  "returns":execute("select owner,command,reason,returned from declined_checkout"),
  "online":execute("select owner,request from pending")}))
check(api("close",num,ptr)(db))
