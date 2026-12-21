"""由 emulators:exec 執行；自行管理唯一 HTTP 伺服器，API 由測試攔截。"""
import subprocess,sys,threading,os
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    # HTTP/1.1 讓瀏覽器重複使用連線。預設的 HTTP/1.0 每個檔案開一條新連線，連跑多組測試會用完
    # Windows 的暫時連接埠（ERR_ADDRESS_IN_USE），隨機有模組載入失敗、整頁空白。
    protocol_version='HTTP/1.1'
    disable_nagle_algorithm=True
    def log_message(self,*args):pass
class Server(ThreadingHTTPServer):
    request_queue_size=128   # 預設只排 5 條連線，瀏覽器同時要很多檔案時可能被拒絕，頁面會空白
server=Server(('127.0.0.1',8123),partial(Quiet,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
os.environ['BASE_URL']='http://127.0.0.1:8123/'
# 自動找出所有瀏覽器測試（tests/test_*.py），新增的測試不會因為忘了加進清單而沒跑。
# test_deployed 會連到正式網站，不在這裡跑。
TESTS=sorted(p.stem.removeprefix('test_') for p in (ROOT/'tests').glob('test_*.py') if p.stem!='test_deployed')
try:
    for name in (sys.argv[1:] or TESTS):
        print('RUN',name,flush=True)
        subprocess.run([sys.executable,f'tests/test_{name}.py'],cwd=ROOT,check=True,timeout=240)
finally:server.shutdown();server.server_close()
