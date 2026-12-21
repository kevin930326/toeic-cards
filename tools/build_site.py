"""把網站需要的檔案整理到一個資料夾，給 GitHub Actions 發布（用法：python tools/build_site.py 輸出資料夾）。

只複製檔案、不改內容。用「允許清單」：文件、測試、工具不會放上網站；
只取 git 有追蹤的檔案，本機的暫存或金鑰檔也不會混進去。
"""
import json,re,shutil,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PUBLISHED=['index.html','manifest.webmanifest','sw.js','.nojekyll','css','js','icons','data']

def build(target):
    if target.exists() and any(target.iterdir()):sys.exit(f'輸出資料夾不是空的，請換一個：{target}')
    listed=subprocess.run(['git','ls-files','-z','--',*PUBLISHED],cwd=ROOT,check=True,capture_output=True).stdout.decode('utf-8')
    files=[f for f in listed.split('\0') if f]
    for name in files:
        copy=target/name;copy.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/name,copy)
    # 離線清單裡的每個檔案都要在，少一個使用者就無法更新到新版
    assets=json.loads(re.search(r'const ASSETS = (\{.*?\});',(target/'sw.js').read_text(encoding='utf-8')).group(1))
    missing=[a for a in assets if not (target/a).is_file()]
    if missing:sys.exit(f'缺少發布清單裡的檔案（新檔案是否忘了 git add？）：{missing}')
    print(f'PASS 已整理 {len(files)} 個檔案到 {target}')

if __name__=='__main__':
    if len(sys.argv)!=2:sys.exit(__doc__)
    build(Path(sys.argv[1]).resolve())
